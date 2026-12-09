import { memo } from "react";
import { renderInlineTitle } from "../model/inline-title";

export const TopicTitle = memo(function TopicTitle({ title }: { title: string }) {
  return <span dangerouslySetInnerHTML={{ __html: renderInlineTitle(title) }} />;
});
