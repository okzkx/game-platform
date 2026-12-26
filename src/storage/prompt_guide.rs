//! 用户自沉淀提示词规范规则私有原子存储（`%LOCALAPPDATA%\game-platform\prompt-guide-custom.json`，支持 `.bak` 自动自愈）。

use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use chrono::Utc;

use crate::model::{CustomPromptRuleInput, CustomPromptRulesEnvelope, PromptGuideRule};
use crate::runtime::prompt_guide_builtin::builtin_chapters;
use crate::storage::atomic::{atomic_write_utf8, make_stable_id, read_json_with_bak_recovery};

const CUSTOM_RULES_FILENAME: &str = "prompt-guide-custom.json";

/// 私有目录中的自定义规范规则文件路径。
pub fn custom_prompt_rules_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join(CUSTOM_RULES_FILENAME)
}

/// 读取用户自定义补充规则（损坏时自动从 `.bak` 恢复，不存在时返回空列表）。
pub fn load_custom_prompt_rules(data_dir: &std::path::Path) -> Result<Vec<PromptGuideRule>> {
    let path = custom_prompt_rules_path(data_dir);
    let outcome = read_json_with_bak_recovery::<CustomPromptRulesEnvelope>(&path)?;
    let mut rules = outcome.data.rules;
    for (idx, r) in rules.iter_mut().enumerate() {
        r.builtin = false;
        if r.code.trim().is_empty() {
            r.code = format!("C{:02}", idx + 1);
        }
    }
    Ok(rules)
}

/// 原子新增或更新一条用户自定义提示词规律并返回最新列表。
pub fn upsert_custom_prompt_rule(
    data_dir: &std::path::Path,
    input: CustomPromptRuleInput,
) -> Result<Vec<PromptGuideRule>> {
    let title = input.title.trim().to_string();
    let summary = input.summary.trim().to_string();
    if title.is_empty() {
        bail!("规则标题不能为空");
    }
    if summary.is_empty() {
        bail!("规律要点不能为空");
    }

    let valid_chapters = builtin_chapters();
    let chapter_id = if valid_chapters.iter().any(|c| c.id == input.chapter_id) {
        input.chapter_id.clone()
    } else {
        "ch8-verification".to_string()
    };

    let now = Utc::now().timestamp();
    let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
    let tags: Vec<String> = input
        .tags
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .take(8)
        .collect();

    let copy_snippet = {
        let raw = input.copy_snippet.trim();
        if raw.is_empty() {
            let good = input.good_prompt.trim();
            if good.is_empty() {
                format!("- **{title}**：{summary}")
            } else {
                format!("- **{title}**：{good}")
            }
        } else {
            raw.to_string()
        }
    };

    let mut rules = load_custom_prompt_rules(data_dir)?;
    let existing_id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    if let Some(target_id) = existing_id
        && let Some(slot) = rules.iter_mut().find(|r| r.id == target_id)
    {
        slot.chapter_id = chapter_id;
        slot.title = title;
        slot.priority = input.priority;
        slot.target_section = input.target_section;
        slot.summary = summary;
        slot.bad_prompt = input.bad_prompt.trim().to_string();
        slot.good_prompt = input.good_prompt.trim().to_string();
        slot.why_it_works = input.why_it_works.trim().to_string();
        slot.case_evidence = input.case_evidence.trim().to_string();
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
        let next_num = rules.len() + 1;
        rules.push(PromptGuideRule {
            id,
            chapter_id,
            code: format!("C{next_num:02}"),
            title,
            priority: input.priority,
            target_section: input.target_section,
            summary,
            bad_prompt: input.bad_prompt.trim().to_string(),
            good_prompt: input.good_prompt.trim().to_string(),
            why_it_works: input.why_it_works.trim().to_string(),
            case_evidence: input.case_evidence.trim().to_string(),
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

/// 删除一条自定义提示词规则并返回最新列表。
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

fn recompute_custom_codes(rules: &mut [PromptGuideRule]) {
    for (idx, r) in rules.iter_mut().enumerate() {
        r.code = format!("C{:02}", idx + 1);
    }
}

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
    use crate::model::{PromptRulePriority, PromptTargetSection};
    use tempfile::TempDir;

    #[test]
    fn persists_edits_deletes_and_recovers_custom_prompt_rules() {
        let tmp = TempDir::new().unwrap();
        assert!(load_custom_prompt_rules(tmp.path()).unwrap().is_empty());

        // 空标题拒绝
        let err = upsert_custom_prompt_rule(
            tmp.path(),
            CustomPromptRuleInput {
                title: "   ".to_string(),
                summary: "有效要点".to_string(),
                ..Default::default()
            },
        );
        assert!(err.is_err());

        // 新增第一条规则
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
                tags: vec!["赛道".to_string(), "平行传输".to_string()],
            },
        )
        .unwrap();
        assert_eq!(list1.len(), 1);
        assert_eq!(list1[0].code, "C01");
        assert!(!list1[0].builtin);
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

        // 删除后列表为空
        let after_del = delete_custom_prompt_rule(tmp.path(), &rule_id).unwrap();
        assert!(after_del.is_empty());
        assert!(delete_custom_prompt_rule(tmp.path(), "nonexistent").is_err());
    }
}
