//! 用户自沉淀提示词规范规则私有原子存储（`%LOCALAPPDATA%\game-platform\prompt-guide-custom.json`，支持 `.bak` 自动自愈）。

use std::collections::HashSet;
use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use chrono::Utc;

use crate::model::{
    CustomPromptRuleInput, CustomPromptRulesEnvelope, PromptGuideRule,
    is_reserved_builtin_rule_id, normalize_prompt_chapter_id,
};
use crate::storage::atomic::{atomic_write_utf8, make_stable_id, read_json_with_bak_recovery};

const CUSTOM_RULES_FILENAME: &str = "prompt-guide-custom.json";
const MAX_TITLE_CHARS: usize = 160;
const MAX_TEXT_FIELD_CHARS: usize = 4000;
const MAX_TAG_CHARS: usize = 32;
const MAX_TAGS_COUNT: usize = 8;

/// 返回私有目录中的自定义规范规则文件路径。
pub fn custom_prompt_rules_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join(CUSTOM_RULES_FILENAME)
}

/// 读取并归一化用户自定义补充规则（主文件损坏时自动从 `.bak` 恢复，不存在时返回空列表）。
pub fn load_custom_prompt_rules(data_dir: &std::path::Path) -> Result<Vec<PromptGuideRule>> {
    let path = custom_prompt_rules_path(data_dir);
    let outcome = read_json_with_bak_recovery::<CustomPromptRulesEnvelope>(&path)?;
    let mut rules = outcome.data.rules;
    let mut seen_ids = HashSet::new();
    for (idx, r) in rules.iter_mut().enumerate() {
        r.builtin = false;
        r.chapter_id = normalize_prompt_chapter_id(&r.chapter_id).to_string();
        r.tags = dedup_and_trim_tags(std::mem::take(&mut r.tags));
        let id_clean = r.id.trim().to_string();
        if id_clean.is_empty()
            || is_reserved_builtin_rule_id(&id_clean)
            || !seen_ids.insert(id_clean.clone())
        {
            let mut seq = idx as u64;
            let generated = loop {
                let cand = make_stable_id("prule", &format!("recover_{}_{seq}", r.title));
                if seen_ids.insert(cand.clone()) {
                    break cand;
                }
                seq += 1;
            };
            r.id = generated;
        } else {
            r.id = id_clean;
        }
    }
    recompute_custom_codes(&mut rules);
    Ok(rules)
}

/// 原子新增或更新一条用户自定义提示词规律并返回最新列表。
pub fn upsert_custom_prompt_rule(
    data_dir: &std::path::Path,
    input: CustomPromptRuleInput,
) -> Result<Vec<PromptGuideRule>> {
    let title = validate_field_len("规则标题", &input.title, MAX_TITLE_CHARS, true)?;
    let summary = validate_field_len("规律要点", &input.summary, MAX_TEXT_FIELD_CHARS, true)?;
    let bad_prompt = validate_field_len("踩坑写法", &input.bad_prompt, MAX_TEXT_FIELD_CHARS, false)?;
    let good_prompt =
        validate_field_len("高分写法", &input.good_prompt, MAX_TEXT_FIELD_CHARS, false)?;
    let why_it_works =
        validate_field_len("底层原因", &input.why_it_works, MAX_TEXT_FIELD_CHARS, false)?;
    let case_evidence =
        validate_field_len("实战印证", &input.case_evidence, MAX_TEXT_FIELD_CHARS, false)?;
    let raw_snippet =
        validate_field_len("复制片段", &input.copy_snippet, MAX_TEXT_FIELD_CHARS, false)?;

    let chapter_id = normalize_prompt_chapter_id(&input.chapter_id).to_string();
    let now = Utc::now().timestamp();
    let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    let tags = dedup_and_trim_tags(input.tags);

    let copy_snippet = if raw_snippet.is_empty() {
        if good_prompt.is_empty() {
            format!("- **{title}**：{summary}")
        } else {
            format!("- **{title}**：{good_prompt}")
        }
    } else {
        raw_snippet
    };

    let existing_id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    if let Some(ref target_id) = existing_id
        && is_reserved_builtin_rule_id(target_id)
    {
        bail!("内置规范规则（{target_id}）为只读正本，请改为新增一条自沉淀补充规则");
    }

    let mut rules = load_custom_prompt_rules(data_dir)?;

    if let Some(target_id) = existing_id
        && let Some(slot) = rules.iter_mut().find(|r| r.id == target_id)
    {
        slot.chapter_id = chapter_id;
        slot.title = title;
        slot.priority = input.priority;
        slot.target_section = input.target_section;
        slot.summary = summary;
        slot.bad_prompt = bad_prompt;
        slot.good_prompt = good_prompt;
        slot.why_it_works = why_it_works;
        slot.case_evidence = case_evidence;
        slot.copy_snippet = copy_snippet;
        slot.tags = tags;
        slot.builtin = false;
        slot.updated_at = now;
    } else {
        let mut seq = 0u64;
        let id = loop {
            let cand = make_stable_id("prule", &format!("{title}_{nanos}_{seq}"));
            if !rules.iter().any(|r| r.id == cand) {
                break cand;
            }
            seq += 1;
        };
        rules.push(PromptGuideRule {
            id,
            chapter_id,
            code: String::new(),
            title,
            priority: input.priority,
            target_section: input.target_section,
            summary,
            bad_prompt,
            good_prompt,
            why_it_works,
            case_evidence,
            copy_snippet,
            tags,
            builtin: false,
            updated_at: now,
        });
    }

    recompute_custom_codes(&mut rules);
    write_custom_rules(data_dir, &rules, now)?;
    Ok(rules)
}

/// 删除指定 ID 的自定义提示词规则并返回最新列表。
pub fn delete_custom_prompt_rule(
    data_dir: &std::path::Path,
    rule_id: &str,
) -> Result<Vec<PromptGuideRule>> {
    let trimmed = rule_id.trim();
    if trimmed.is_empty() {
        bail!("规则 ID 不能为空");
    }
    let mut rules = load_custom_prompt_rules(data_dir)?;
    let prev_len = rules.len();
    rules.retain(|r| r.id != trimmed);
    if rules.len() == prev_len {
        bail!("未找到可删除的自定义规则：{trimmed}");
    }
    recompute_custom_codes(&mut rules);
    write_custom_rules(data_dir, &rules, Utc::now().timestamp())?;
    Ok(rules)
}

/// 校验字段非空与最大字符数上限，避免超大文本撑爆私有状态文件。
fn validate_field_len(label: &str, raw: &str, max_chars: usize, required: bool) -> Result<String> {
    let trimmed = raw.trim();
    if required && trimmed.is_empty() {
        bail!("{label}不能为空");
    }
    if trimmed.chars().count() > max_chars {
        bail!("{label}不能超过 {max_chars} 个字符");
    }
    Ok(trimmed.to_string())
}

/// 对标签列表去空白、按字符数截断、保序去重并限制最多 8 个。
fn dedup_and_trim_tags(raw: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let trimmed = item.trim();
        if trimmed.is_empty() {
            continue;
        }
        let clipped: String = trimmed.chars().take(MAX_TAG_CHARS).collect();
        if seen.insert(clipped.to_lowercase()) {
            out.push(clipped);
            if out.len() >= MAX_TAGS_COUNT {
                break;
            }
        }
    }
    out
}

/// 按当前顺序重新分配 `C01`、`C02` 连续展示编号。
fn recompute_custom_codes(rules: &mut [PromptGuideRule]) {
    for (idx, r) in rules.iter_mut().enumerate() {
        r.code = format!("C{:02}", idx + 1);
    }
}

/// 将自定义规则列表原子序列化写入 `prompt-guide-custom.json`（自动维护 `.bak`）。
fn write_custom_rules(
    data_dir: &std::path::Path,
    rules: &[PromptGuideRule],
    updated_at: i64,
) -> Result<()> {
    let env = CustomPromptRulesEnvelope {
        version: 1,
        updated_at,
        rules: rules.to_vec(),
    };
    let json = serde_json::to_string_pretty(&env).context("序列化自定义提示词规范失败")?;
    atomic_write_utf8(&custom_prompt_rules_path(data_dir), &(json + "\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{DEFAULT_PROMPT_CHAPTER_ID, PromptRulePriority, PromptTargetSection};
    use tempfile::TempDir;

    #[test]
    fn persists_edits_deletes_and_recovers_custom_prompt_rules() {
        let tmp = TempDir::new().unwrap();
        assert!(load_custom_prompt_rules(tmp.path()).unwrap().is_empty());

        // 空标题与超长标题、内置 ID 冲突均被拦截
        assert!(
            upsert_custom_prompt_rule(
                tmp.path(),
                CustomPromptRuleInput {
                    title: "   ".to_string(),
                    summary: "有效要点".to_string(),
                    ..Default::default()
                },
            )
            .is_err()
        );
        assert!(
            upsert_custom_prompt_rule(
                tmp.path(),
                CustomPromptRuleInput {
                    title: "超".repeat(MAX_TITLE_CHARS + 1),
                    summary: "有效要点".to_string(),
                    ..Default::default()
                },
            )
            .is_err()
        );
        assert!(
            upsert_custom_prompt_rule(
                tmp.path(),
                CustomPromptRuleInput {
                    id: Some("r1-1".to_string()),
                    title: "试图覆盖内置规则".to_string(),
                    summary: "应拒绝".to_string(),
                    ..Default::default()
                },
            )
            .is_err()
        );

        // 新增规则并验证重复标签保序去重
        let list1 = upsert_custom_prompt_rule(
            tmp.path(),
            CustomPromptRuleInput {
                id: None,
                chapter_id: "ch5-physics-pacing".to_string(),
                title: "立体赛道必须用平行传输标架防翻转".to_string(),
                priority: PromptRulePriority::Must,
                target_section: PromptTargetSection::Gameplay,
                summary: "闭环起伏赛道严禁默认 Frenet 标架在拐点翻转，须采用平行传输标架。".to_string(),
                bad_prompt: "沿曲线挤出一条立体跑道".to_string(),
                good_prompt: "沿闭合 CatmullRom 样条采用平行传输标架无翻转挤出路面，并首尾扭转角闭合校正".to_string(),
                why_it_works: "拐点曲率归零时 Frenet 法线会 180° 瞬翻导致路面拧麻花".to_string(),
                case_evidence: "卡丁车立体回环赛道前置教训".to_string(),
                copy_snippet: String::new(),
                tags: vec![
                    "赛道".to_string(),
                    "平行传输".to_string(),
                    "赛道".to_string(),
                    "  ".to_string(),
                ],
            },
        )
        .unwrap();
        assert_eq!(list1.len(), 1);
        assert_eq!(list1[0].code, "C01");
        assert!(!list1[0].builtin);
        assert_eq!(list1[0].tags, vec!["赛道", "平行传输"]);
        assert!(list1[0].copy_snippet.contains("平行传输标架"));

        // 更新第一条规则并触发 .bak 备份
        let rule_id = list1[0].id.clone();
        let list2 = upsert_custom_prompt_rule(
            tmp.path(),
            CustomPromptRuleInput {
                id: Some(rule_id.clone()),
                chapter_id: "ch5-physics-pacing".to_string(),
                title: "立体赛道必须用平行传输标架防翻转（修订版）".to_string(),
                priority: PromptRulePriority::Pitfall,
                target_section: PromptTargetSection::Tech,
                summary: "修订后的要点".to_string(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(list2.len(), 1);
        assert_eq!(list2[0].id, rule_id);
        assert_eq!(list2[0].title, "立体赛道必须用平行传输标架防翻转（修订版）");

        // 模拟主文件损坏，验证 .bak 自动自愈回上一版有效数据
        std::fs::write(custom_prompt_rules_path(tmp.path()), "{corrupt").unwrap();
        let recovered = load_custom_prompt_rules(tmp.path()).unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].title, "立体赛道必须用平行传输标架防翻转");

        // 手改磁盘含非法 chapterId 与缺失 code 时自动归一化
        std::fs::write(
            custom_prompt_rules_path(tmp.path()),
            r#"{"version":1,"updatedAt":1,"rules":[{"id":"prule_x","chapterId":"unknown","title":"磁盘异常章","summary":"要点","tags":["A","a"]}]}"#,
        )
        .unwrap();
        let norm = load_custom_prompt_rules(tmp.path()).unwrap();
        assert_eq!(norm[0].chapter_id, DEFAULT_PROMPT_CHAPTER_ID);
        assert_eq!(norm[0].code, "C01");
        assert_eq!(norm[0].tags, vec!["A"]);

        // 删除后列表为空
        let after_del = delete_custom_prompt_rule(tmp.path(), "prule_x").unwrap();
        assert!(after_del.is_empty());
        assert!(delete_custom_prompt_rule(tmp.path(), "nonexistent").is_err());
    }
}
