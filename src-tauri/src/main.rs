// Pas de fenêtre de console sous Windows en version finale. À garder.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    nomina_lib::run();
}
