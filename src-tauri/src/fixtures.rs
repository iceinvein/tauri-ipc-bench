//! Single source of image bytes. Everything looks up by id.

pub struct Fixture {
    pub id: &'static str,
    pub mime: &'static str,
    pub bytes: &'static [u8],
}

pub static FIXTURES: &[Fixture] = &[
    Fixture {
        id: "small",
        mime: "image/webp",
        bytes: include_bytes!("../fixtures/small.webp"),
    },
    Fixture {
        id: "medium",
        mime: "image/png",
        bytes: include_bytes!("../fixtures/medium.png"),
    },
    Fixture {
        id: "large",
        mime: "image/png",
        bytes: include_bytes!("../fixtures/large.png"),
    },
];

pub fn get(id: &str) -> Option<&'static Fixture> {
    FIXTURES.iter().find(|f| f.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_ids_resolve_with_nonempty_bytes() {
        for id in ["small", "medium", "large"] {
            let f = get(id).expect("fixture must exist");
            assert!(!f.bytes.is_empty(), "{id} must have bytes");
        }
    }

    #[test]
    fn unknown_id_is_none() {
        assert!(get("nope").is_none());
    }
}
