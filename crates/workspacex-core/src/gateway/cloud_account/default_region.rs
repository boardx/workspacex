//! First-run hint only. Never send an address or credential to discover a region.

pub(super) fn recommended() -> &'static str {
    system_region()
        .or_else(|| {
            ["LC_ALL", "LANG"]
                .iter()
                .find_map(|key| locale_region(&std::env::var(key).ok()?))
        })
        .unwrap_or("cn")
}

fn country_region(code: &str) -> Option<&'static str> {
    if code.len() != 2 || !code.bytes().all(|b| b.is_ascii_alphabetic()) {
        return None;
    }
    match code.to_ascii_uppercase().as_str() {
        "CN" => Some("cn"),
        "ZZ" | "XX" => None,
        _ => Some("us"),
    }
}

// Only the territory component is meaningful. Language and script alone
// (e.g. zh-Hans, en) do not tell us where the account should be hosted.
fn locale_region(locale: &str) -> Option<&'static str> {
    let mut parts = locale.trim().split(['.', '@']).next()?.split(['-', '_']);
    let language = parts.next()?;
    if !(2..=3).contains(&language.len()) || !language.bytes().all(|b| b.is_ascii_alphabetic()) {
        return None;
    }
    let mut part = parts.next()?;
    if part.len() == 4 && part.bytes().all(|b| b.is_ascii_alphabetic()) {
        part = parts.next()?;
    }
    country_region(part)
}

#[cfg(target_os = "macos")]
fn system_region() -> Option<&'static str> {
    // AppleLocale follows System Settings > Language & Region > Region.
    // AppleLanguages contains the preferred display languages instead.
    let output = std::process::Command::new("/usr/bin/defaults")
        .args(["read", "-g", "AppleLocale"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    locale_region(std::str::from_utf8(&output.stdout).ok()?)
}

#[cfg(target_os = "windows")]
fn system_region() -> Option<&'static str> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultGeoName(name: *mut u16, count: i32) -> i32;
    }
    let mut name = [0u16; 16];
    // SAFETY: Windows receives a writable UTF-16 buffer and its length in code units.
    if unsafe { GetUserDefaultGeoName(name.as_mut_ptr(), name.len() as i32) } == 0 {
        return None;
    }
    let end = name.iter().position(|&ch| ch == 0)?;
    country_region(&String::from_utf16(&name[..end]).ok()?)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn system_region() -> Option<&'static str> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn territory_overrides_display_language_and_script() {
        for locale in [
            "en_CN",
            "zh-Hans_CN@calendar=chinese",
            "en-cn.UTF-8",
            "zh_CN\n",
        ] {
            assert_eq!(locale_region(locale), Some("cn"), "{locale}");
        }
        for locale in [
            "zh_US",
            "zh-Hans-SG",
            "zh-Hant_HK",
            "zh_MO",
            "zh_TW",
            "de_DE",
        ] {
            assert_eq!(locale_region(locale), Some("us"), "{locale}");
        }
        for locale in [
            "en",
            "zh-Hans",
            "en-USX",
            "und_ZZ",
            "zh-u-ca-chinese",
            "C",
            "",
        ] {
            assert_eq!(locale_region(locale), None, "{locale}");
        }
    }
}
