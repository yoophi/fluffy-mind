use crate::{
    application::{Document, MarkdownSource},
    domain::{MindMap, Node},
};
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use std::path::Path;

pub(super) fn import(path: &Path, text: String) -> Result<Document, String> {
    let filename = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let fallback = path.file_stem().unwrap_or_default().to_string_lossy();
    let mut nodes = vec![Node {
        id: "root".into(),
        parent_id: None,
        title: fallback.to_string(),
        color: None,
        font_size: None,
        photo: None,
        root_position: None,
        status: None,
        note: None,
        side: None,
    }];
    // Byte offset and depth of each node, for error messages.
    let mut starts = vec![0];
    let mut depths = vec![0];
    let mut headings: Vec<(u8, usize)> = Vec::new();
    let mut items: Vec<usize> = Vec::new();
    let mut active = None;
    let mut first_heading = None;
    let mut skip = 0;
    let input = text.strip_prefix('\u{feff}').unwrap_or(&text);
    for (event, range) in Parser::new_ext(input, Options::ENABLE_TABLES).into_offset_iter() {
        match event {
            Event::Start(Tag::CodeBlock(_) | Tag::Table(_) | Tag::HtmlBlock) => skip += 1,
            Event::End(TagEnd::CodeBlock | TagEnd::Table | TagEnd::HtmlBlock) => skip -= 1,
            _ if skip > 0 => (),
            Event::Start(tag @ (Tag::Heading { .. } | Tag::Item)) => {
                if nodes.len() > 1000 {
                    return Err(format!("Too many topics near byte {}.", range.start));
                }
                let i = nodes.len();
                let parent = match tag {
                    Tag::Heading { level, .. } if items.is_empty() => {
                        let level = level as u8;
                        while headings.last().is_some_and(|(n, _)| *n >= level) {
                            headings.pop();
                        }
                        let parent = headings.last().map(|h| h.1).unwrap_or(0);
                        headings.push((level, i));
                        first_heading.get_or_insert(i);
                        parent
                    }
                    Tag::Item => {
                        let parent = items
                            .last()
                            .copied()
                            .or_else(|| headings.last().map(|h| h.1))
                            .unwrap_or(0);
                        items.push(i);
                        parent
                    }
                    _ => continue,
                };
                starts.push(range.start);
                depths.push(depths[parent] + 1);
                nodes.push(Node {
                    id: format!("n{i}"),
                    parent_id: Some(nodes[parent].id.clone()),
                    title: String::new(),
                    color: None,
                    font_size: None,
                    photo: None,
                    root_position: None,
                    status: None,
                    note: None,
                    side: None,
                });
                active = Some(i);
            }
            Event::Text(value) | Event::Code(value) if active.is_some() => {
                nodes[active.unwrap()].title.push_str(&value)
            }
            Event::SoftBreak | Event::HardBreak if active.is_some() => {
                nodes[active.unwrap()].title.push('\n')
            }
            Event::End(TagEnd::Heading(_) | TagEnd::Paragraph) => active = None,
            Event::End(TagEnd::Item) => {
                items.pop();
                active = None;
            }
            _ => (),
        }
    }
    if let Some(i) = first_heading {
        if nodes
            .iter()
            .filter(|n| n.parent_id.as_deref() == Some("root"))
            .count()
            == 1
            && nodes[i].parent_id.as_deref() == Some("root")
        {
            nodes[i].parent_id = None;
            nodes.remove(0);
            starts.remove(0);
            depths.remove(0);
            depths.iter_mut().for_each(|depth| *depth -= 1);
        }
    }
    for ((node, start), depth) in nodes.iter().zip(&starts).zip(&depths) {
        if *depth > 64 {
            return Err(format!(
                "Topic near byte {start} is nested deeper than 64 levels."
            ));
        }
        if node.title.trim().is_empty() || node.title.chars().count() > 160 {
            return Err(format!(
                "Topic near byte {start} must have a title of 1–160 characters."
            ));
        }
    }
    let mut doc = Document::new(MindMap {
        version: 1,
        title: None,
        root_id: nodes[0].id.clone(),
        nodes,
    });
    doc.source_markdown = Some(MarkdownSource { filename, text });
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_point_at_the_offending_topic() {
        let deep: String = (0..66)
            .map(|i| format!("{}- t\n", "  ".repeat(i)))
            .collect();
        let error = import(Path::new("deep.md"), deep.clone()).err().unwrap();
        let start = deep.match_indices("- t").nth(64).unwrap().0;
        assert_eq!(
            error,
            format!("Topic near byte {start} is nested deeper than 64 levels.")
        );

        let long = format!("# Root\n\n- ok\n- {}\n", "x".repeat(161));
        let start = long.rfind("- ").unwrap();
        let error = import(Path::new("long.md"), long).err().unwrap();
        assert_eq!(
            error,
            format!("Topic near byte {start} must have a title of 1–160 characters.")
        );

        let fine: String = (0..64)
            .map(|i| format!("{}- t\n", "  ".repeat(i)))
            .collect();
        assert!(import(Path::new("fine.md"), fine).is_ok());
    }
}
