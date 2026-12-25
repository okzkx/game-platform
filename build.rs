//! 根 crate 构建脚本：在编译期收集离线共享 Three.js 模块、`shared/gp-sdk.js` 与 `games/**` 内置小游戏资源，
//! 确保独立编译后的 Release `game-platform.exe` 在任何离线环境下零外网即开即玩。

use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());

    println!("cargo:rerun-if-changed=shared/gp-sdk.js");
    println!("cargo:rerun-if-changed=games");
    println!("cargo:rerun-if-changed=dist-mcp/index.html");
    println!("cargo:rerun-if-changed=node_modules/three/build/three.module.min.js");
    println!("cargo:rerun-if-changed=node_modules/three/build/three.core.min.js");

    let mut code = String::new();
    code.push_str("// 自动生成：离线共享 Three.js、MCP 单文件界面与内置游戏资源表\n");

    // 1. 共享离线 Three.js ES 模块（three.module.min.js + three.core.min.js）、gp-sdk.js 与可选 MCP 单文件界面
    let three_mod = manifest_dir.join("node_modules/three/build/three.module.min.js");
    let three_core = manifest_dir.join("node_modules/three/build/three.core.min.js");
    let gp_sdk = manifest_dir.join("shared/gp-sdk.js");
    let mcp_html = manifest_dir.join("dist-mcp/index.html");

    write_embedded_const(&mut code, "EMBEDDED_THREE_MODULE_JS", &three_mod);
    write_embedded_const(&mut code, "EMBEDDED_THREE_CORE_JS", &three_core);
    write_embedded_const(&mut code, "EMBEDDED_GP_SDK_JS", &gp_sdk);
    write_embedded_const(&mut code, "EMBEDDED_MCP_APP_HTML", &mcp_html);

    // 2. 递归收录 games/** 内置纯 Web Three.js 小游戏全部文件
    let games_dir = manifest_dir.join("games");
    let mut entries: Vec<(String, PathBuf)> = Vec::new();
    if games_dir.is_dir() {
        collect_files(&games_dir, &games_dir, &mut entries);
        entries.sort_by(|a, b| a.0.cmp(&b.0));
    }

    code.push_str("pub const EMBEDDED_BUILTIN_FILES: &[(&str, &[u8])] = &[\n");
    for (rel, abs) in &entries {
        println!("cargo:rerun-if-changed={}", abs.display());
        let abs_str = abs.to_string_lossy().replace('\\', "/");
        code.push_str(&format!(
            "    ({:?}, include_bytes!({:?})),\n",
            rel, abs_str
        ));
    }
    code.push_str("];\n");

    fs::write(out_dir.join("embedded_assets.rs"), code).expect("写入 embedded_assets.rs 失败");
}

fn write_embedded_const(code: &mut String, name: &str, path: &Path) {
    if path.is_file() {
        let abs_str = path.to_string_lossy().replace('\\', "/");
        code.push_str(&format!(
            "pub const {name}: &[u8] = include_bytes!({:?});\n",
            abs_str
        ));
    } else {
        code.push_str(&format!("pub const {name}: &[u8] = b\"\";\n"));
    }
}

fn collect_files(base: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(read) = fs::read_dir(dir) else {
        return;
    };
    for entry in read.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_files(base, &p, out);
        } else if p.is_file()
            && let Ok(rel) = p.strip_prefix(base)
        {
            let key = rel.to_string_lossy().replace('\\', "/");
            out.push((key, p));
        }
    }
}
