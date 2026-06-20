#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri_ipc_bench_lib::run()
}
