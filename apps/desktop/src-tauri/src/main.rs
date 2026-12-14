#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vox_desktop_lib::wait_for_parent_pid_arg();
    vox_desktop_lib::run();
}
