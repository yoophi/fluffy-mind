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
        note: None,
        side: None,
    }];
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
                nodes.push(Node {
                    id: format!("n{i}"),
                    parent_id: Some(nodes[parent].id.clone()),
                    title: String::new(),
                    color: None,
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
        }
    }
    for node in &nodes {
        if node.title.trim().is_empty() || node.title.chars().count() > 160 {
            return Err(format!(
                "Topic {} must have a title of 1–160 characters.",
                node.id
            ));
        }
    }
    let mut doc = Document::new(MindMap {
        version: 1,
        root_id: nodes[0].id.clone(),
        nodes,
    });
    doc.source_markdown = Some(MarkdownSource { filename, text });
    Ok(doc)
}
