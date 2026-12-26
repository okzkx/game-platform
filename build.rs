//! 根 crate 构建脚本：仅在编译期收集平台底座资产（离线共享 Three.js 模块、`shared/gp-sdk.js` 与可选 MCP 单文件界面）；
//! `games/**` 创意试玩游戏包改为运行时动态读盘加载，不再嵌入二进制，避免游戏迭代触发平台重编。

use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());

    println!("cargo:rerun-if-changed=shared/gp-sdk.js");
    println!("cargo:rerun-if-changed=dist-mcp/index.html");
    println!("cargo:rerun-if-changed=node_modules/three/build/three.module.min.js");
    println!("cargo:rerun-if-changed=node_modules/three/build/three.core.min.js");

    let mut code = String::new();
    code.push_str("// 自动生成：离线共享 Three.js、gp-sdk.js 与 MCP 单文件界面内嵌表（游戏资产已解耦为运行时动态加载）\n");

    // 共享离线 Three.js ES 模块（three.module.min.js + three.core.min.js）、gp-sdk.js 与可选 MCP 单文件界面
    let three_mod = manifest_dir.join("node_modules/three/build/three.module.min.js");
    let three_core = manifest_dir.join("node_modules/three/build/three.core.min.js");
    let gp_sdk = manifest_dir.join("shared/gp-sdk.js");
    let mcp_html = manifest_dir.join("dist-mcp/index.html");

    write_embedded_const(&mut code, "EMBEDDED_THREE_MODULE_JS", &three_mod);
    write_embedded_const(&mut code, "EMBEDDED_THREE_CORE_JS", &three_core);
    write_embedded_const(&mut code, "EMBEDDED_GP_SDK_JS", &gp_sdk);
    write_embedded_const(&mut code, "EMBEDDED_MCP_APP_HTML", &mcp_html);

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
