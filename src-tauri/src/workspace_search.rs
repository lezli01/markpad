use std::path::{Path, PathBuf};

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

// `.svg` opens as XML too, but is left out here: path data and embedded images
// would drown the results.
const SUPPORTED_EXTENSIONS: [&str; 10] = [
    "md", "markdown", "json", "yaml", "yml", "xml", "xsd", "xsl", "xslt", "plist",
];
const PREVIEW_LIMIT: usize = 160;
// Folders that hold tooling, never documents someone is looking for, and can be
// vast: not descended into.
const SKIPPED_DIRECTORIES: [&str; 2] = [".git", "node_modules"];

/// How the query is matched, mirroring the find bar's toggles, plus optional
/// comma-separated globs on the path relative to the folder.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    pub match_case: bool,
    pub whole_word: bool,
    pub regexp: bool,
    pub include: String,
    pub exclude: String,
}

struct Matcher {
    pattern: Regex,
    whole_word: bool,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

impl Matcher {
    fn new(query: &str, options: &SearchOptions) -> Result<Self, String> {
        let source = if options.regexp {
            query.to_string()
        } else {
            regex::escape(query)
        };
        let pattern = RegexBuilder::new(&source)
            .case_insensitive(!options.match_case)
            .build()
            .map_err(|_| "The search is not a valid regular expression.".to_string())?;
        Ok(Self {
            pattern,
            whole_word: options.whole_word,
        })
    }

    fn is_match(&self, line: &str) -> bool {
        if !self.whole_word {
            return self.pattern.is_match(line);
        }
        self.pattern.find_iter(line).any(|m| {
            !m.as_str().is_empty()
                && !line[..m.start()]
                    .chars()
                    .next_back()
                    .is_some_and(is_word_char)
                && !line[m.end()..].chars().next().is_some_and(is_word_char)
        })
    }
}

/// Compile comma-separated globs (`*.md, docs/**`) into one pattern. `*` and
/// `?` stay within a folder, `**` crosses folders, and a glob without a `/`
/// matches the file name anywhere in the tree.
fn compile_globs(list: &str) -> Option<Regex> {
    let parts: Vec<String> = list
        .split(',')
        .map(str::trim)
        .filter(|glob| !glob.is_empty())
        .map(|glob| {
            let mut out = String::new();
            let mut chars = glob.trim_start_matches("./").chars().peekable();
            while let Some(c) = chars.next() {
                match c {
                    '*' if chars.peek() == Some(&'*') => {
                        chars.next();
                        if chars.peek() == Some(&'/') {
                            chars.next();
                            out.push_str("(?:.*/)?");
                        } else {
                            out.push_str(".*");
                        }
                    }
                    '*' => out.push_str("[^/]*"),
                    '?' => out.push_str("[^/]"),
                    '\\' | '/' => out.push('/'),
                    _ => out.push_str(&regex::escape(&c.to_string())),
                }
            }
            if glob.contains('/') {
                format!("^{out}(?:/.*)?$")
            } else {
                format!("(?:^|/){out}(?:/.*)?$")
            }
        })
        .collect();
    if parts.is_empty() {
        return None;
    }
    RegexBuilder::new(&parts.join("|"))
        .case_insensitive(true)
        .build()
        .ok()
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSearchMatch {
    pub line_number: usize,
    pub preview: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSearchFile {
    pub name: String,
    pub path: String,
    pub relative_path: String,
    pub matches: Vec<WorkspaceSearchMatch>,
}

fn is_supported_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            SUPPORTED_EXTENSIONS
                .iter()
                .any(|supported| extension.eq_ignore_ascii_case(supported))
        })
}

fn shorten_preview(line: &str) -> String {
    let trimmed = line.trim();
    let mut chars = trimmed.chars();
    let preview: String = chars.by_ref().take(PREVIEW_LIMIT).collect();
    if chars.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}

fn collect_supported_files(root: &Path) -> Result<Vec<PathBuf>, String> {
    let mut directories = vec![root.to_path_buf()];
    let mut files = Vec::new();

    while let Some(directory) = directories.pop() {
        let entries = match std::fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(error) if directory == root => return Err(error.to_string()),
            // One unreadable nested folder should not hide matches elsewhere.
            Err(_) => continue,
        };

        for entry in entries.flatten() {
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            // Do not follow symlinks: a workspace can contain cycles or links
            // that escape the folder the user explicitly selected.
            if file_type.is_symlink() {
                continue;
            }
            let path = entry.path();
            if file_type.is_dir() {
                let name = entry.file_name();
                if SKIPPED_DIRECTORIES.iter().any(|skip| name == *skip) {
                    continue;
                }
                directories.push(path);
            } else if file_type.is_file() && is_supported_file(&path) {
                files.push(path);
            }
        }
    }

    files.sort_by_cached_key(|path| path.to_string_lossy().to_lowercase());
    Ok(files)
}

fn search_workspace_impl(
    root: &Path,
    query: &str,
    options: &SearchOptions,
) -> Result<Vec<WorkspaceSearchFile>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if !root.is_dir() {
        return Err("The selected workspace folder is no longer available.".to_string());
    }

    let matcher = Matcher::new(query, options)?;
    let include = compile_globs(&options.include);
    let exclude = compile_globs(&options.exclude);
    let mut results = Vec::new();
    for path in collect_supported_files(root)? {
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        if include
            .as_ref()
            .is_some_and(|glob| !glob.is_match(&relative))
            || exclude
                .as_ref()
                .is_some_and(|glob| glob.is_match(&relative))
        {
            continue;
        }
        // Decoded like an opened document, so a UTF-16 or Windows-1252 file is
        // searched too. Binary, locked or unreadable files are skipped.
        let Ok(content) = std::fs::read(&path)
            .map_err(|err| err.to_string())
            .and_then(|bytes| crate::text_file::decode(&bytes))
            .map(|decoded| decoded.content)
        else {
            continue;
        };
        let matches: Vec<WorkspaceSearchMatch> = content
            .lines()
            .enumerate()
            .filter(|(_, line)| matcher.is_match(line))
            .map(|(index, line)| WorkspaceSearchMatch {
                line_number: index + 1,
                preview: shorten_preview(line),
            })
            .collect();

        if matches.is_empty() {
            continue;
        }

        let relative_path = path.strip_prefix(root).unwrap_or(&path);
        results.push(WorkspaceSearchFile {
            name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            path: path.to_string_lossy().into_owned(),
            relative_path: relative_path.to_string_lossy().into_owned(),
            matches,
        });
    }

    Ok(results)
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

/// One level of the file tree: sub-folders first, then the documents markpad
/// opens (SVG included here, unlike in search), each sorted by name. Hidden
/// entries and tooling folders are left out.
fn list_directory_impl(dir: &Path) -> Result<Vec<DirectoryEntry>, String> {
    let mut entries: Vec<DirectoryEntry> = std::fs::read_dir(dir)
        .map_err(|err| err.to_string())?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || SKIPPED_DIRECTORIES.contains(&name.as_str()) {
                return None;
            }
            let path = entry.path();
            // Follow symlinks for display; search still does not.
            let is_dir = path.is_dir();
            let is_svg = path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("svg"));
            if !is_dir && !is_supported_file(&path) && !is_svg {
                return None;
            }
            Some(DirectoryEntry {
                name,
                path: path.to_string_lossy().into_owned(),
                is_dir,
            })
        })
        .collect();
    entries.sort_by_cached_key(|e| (!e.is_dir, e.name.to_lowercase()));
    Ok(entries)
}

#[tauri::command(async)]
pub fn list_directory(path: String) -> Result<Vec<DirectoryEntry>, String> {
    list_directory_impl(Path::new(&path))
}

/// Search supported text documents beneath an explicitly selected workspace.
/// `async` on the command macro moves the blocking traversal off the main
/// thread, keeping the webview responsive while larger folders are scanned.
#[tauri::command(async)]
pub fn search_workspace(
    root_path: String,
    query: String,
    options: Option<SearchOptions>,
) -> Result<Vec<WorkspaceSearchFile>, String> {
    let root = PathBuf::from(root_path);
    search_workspace_impl(&root, &query, &options.unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fixture_root() -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock before epoch")
            .as_nanos();
        std::env::temp_dir().join(format!(
            "markpad-workspace-search-{}-{nonce}",
            std::process::id()
        ))
    }

    #[test]
    fn searches_supported_files_recursively_and_groups_matching_lines() {
        let root = fixture_root();
        let nested = root.join("notes");
        std::fs::create_dir_all(&nested).expect("create fixture folders");
        std::fs::write(
            root.join("README.md"),
            "First Needle\nno match\nsecond needle\n",
        )
        .expect("write markdown fixture");
        std::fs::write(nested.join("data.JSON"), "{\"key\": \"NEEDLE\"}\n")
            .expect("write json fixture");
        std::fs::write(nested.join("ignored.txt"), "needle\n").expect("write ignored fixture");

        let results = search_workspace_impl(&root, "needle", &SearchOptions::default())
            .expect("search succeeds");

        assert_eq!(results.len(), 2);
        let markdown = results
            .iter()
            .find(|file| file.name == "README.md")
            .expect("markdown result");
        assert_eq!(markdown.matches.len(), 2);
        assert_eq!(markdown.matches[0].line_number, 1);
        assert_eq!(markdown.matches[1].line_number, 3);
        let json = results
            .iter()
            .find(|file| file.name == "data.JSON")
            .expect("json result");
        assert_eq!(json.matches[0].line_number, 1);

        std::fs::remove_dir_all(&root).expect("remove fixture folder");
    }

    #[test]
    fn searches_xml_files_but_not_svg() {
        let root = fixture_root();
        std::fs::create_dir_all(&root).expect("create fixture folder");
        for name in ["a.xml", "b.plist", "c.svg"] {
            std::fs::write(root.join(name), "<needle/>\n").expect("write fixture");
        }

        let files = search_workspace_impl(&root, "needle", &SearchOptions::default())
            .expect("search succeeds");
        let mut names: Vec<_> = files.iter().map(|file| file.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, ["a.xml", "b.plist"]);

        std::fs::remove_dir_all(root).expect("remove fixture folder");
    }

    #[test]
    fn options_and_globs_narrow_the_search() {
        let root = fixture_root();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::write(root.join("a.md"), "Cat\ncategory\n").unwrap();
        std::fs::write(root.join("docs/b.md"), "cat\n").unwrap();
        std::fs::write(root.join("node_modules/pkg/c.md"), "cat\n").unwrap();

        let run = |query: &str, options: SearchOptions| {
            let mut found: Vec<(String, usize)> = search_workspace_impl(&root, query, &options)
                .unwrap()
                .into_iter()
                .map(|f| (f.relative_path.replace('\\', "/"), f.matches.len()))
                .collect();
            found.sort();
            found
        };

        assert_eq!(
            run("cat", SearchOptions::default()),
            [("a.md".to_string(), 2), ("docs/b.md".to_string(), 1)]
        );
        assert_eq!(
            run(
                "cat",
                SearchOptions {
                    match_case: true,
                    ..Default::default()
                }
            ),
            [("a.md".to_string(), 1), ("docs/b.md".to_string(), 1)]
        );
        assert_eq!(
            run(
                "cat",
                SearchOptions {
                    whole_word: true,
                    ..Default::default()
                }
            ),
            [("a.md".to_string(), 1), ("docs/b.md".to_string(), 1)]
        );
        assert_eq!(
            run(
                "^c.t$",
                SearchOptions {
                    regexp: true,
                    ..Default::default()
                }
            ),
            [("a.md".to_string(), 1), ("docs/b.md".to_string(), 1)]
        );
        assert_eq!(
            run(
                "cat",
                SearchOptions {
                    include: "docs/**".into(),
                    ..Default::default()
                }
            ),
            [("docs/b.md".to_string(), 1)]
        );
        assert_eq!(
            run(
                "cat",
                SearchOptions {
                    exclude: "b.md".into(),
                    ..Default::default()
                }
            ),
            [("a.md".to_string(), 2)]
        );
        assert!(search_workspace_impl(
            &root,
            "(",
            &SearchOptions {
                regexp: true,
                ..Default::default()
            }
        )
        .is_err());

        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn lists_folders_then_documents() {
        let root = fixture_root();
        std::fs::create_dir_all(root.join("zeta")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::create_dir_all(root.join("node_modules")).unwrap();
        for name in ["b.md", "A.json", "pic.svg", "notes.txt", ".hidden.md"] {
            std::fs::write(root.join(name), "").unwrap();
        }
        let names: Vec<_> = list_directory_impl(&root)
            .unwrap()
            .into_iter()
            .map(|e| (e.name, e.is_dir))
            .collect();
        assert_eq!(
            names,
            [
                ("zeta".to_string(), true),
                ("A.json".to_string(), false),
                ("b.md".to_string(), false),
                ("pic.svg".to_string(), false),
            ]
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn empty_queries_do_not_traverse_the_workspace() {
        let missing = fixture_root();
        assert_eq!(
            search_workspace_impl(&missing, "  ", &SearchOptions::default())
                .expect("empty search succeeds"),
            Vec::<WorkspaceSearchFile>::new()
        );
    }
}
