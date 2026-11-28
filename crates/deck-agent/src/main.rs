use deck_core::schema::PLUGIN_RENDERERS;

fn main() {
    println!(
        "Deck agent (Rust rewrite) — {} safe plugin renderers",
        PLUGIN_RENDERERS.len()
    );
}
