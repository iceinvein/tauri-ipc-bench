mod commands;
mod fixtures;

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_image_base64,
            commands::get_image_bytes,
            commands::stream_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
