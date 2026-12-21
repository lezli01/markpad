mod file_ops;
mod launch_files;
mod menu;
mod navigation;
mod quit;
mod session;
mod text_file;
mod workspace_search;

/// Relaunches after an update. `request_restart` always goes through
/// `RunEvent::Exit`, which is where the single-instance lock is released;
/// `restart` can skip it, and the new process would then defer to this one.
#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.request_restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            launch_files::handle_second_invocation(app, argv, cwd);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Window size, position and maximized state, restored on launch.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .menu(menu::build)
        .on_menu_event(|app, event| menu::handle_event(app, event.id().as_ref()))
        .manage(launch_files::LaunchFilesState::default())
        .setup(|app| {
            navigation::create_main_window(app)?;
            launch_files::ingest_initial_args(app.handle().clone(), std::env::args().collect());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            restart_app,
            quit::quit_app,
            menu::print_document,
            file_ops::rename_path,
            file_ops::trash_path,
            file_ops::save_pasted_image,
            launch_files::get_pending_files,
            text_file::read_text_file_by_path,
            text_file::write_text_file_by_path,
            launch_files::stat_text_file_by_path,
            session::load_session,
            session::save_session,
            workspace_search::search_workspace,
            workspace_search::list_directory
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                launch_files::handle_opened_urls(app, urls);
            }
            tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } => {
                api.prevent_close();
                quit::request_quit(app);
            }
            // `None` is an exit the user asked for (Cmd+Q, the last window
            // closing); programmatic exits carry a code and are let through.
            tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                quit::request_quit(app);
            }
            _ => {}
        });
}
