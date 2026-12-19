#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vekko_chat_lib::wait_for_parent_pid_arg();
    vekko_chat_lib::run();
}
