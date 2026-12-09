import { MediaWorkbench } from "@/features/media-studio/MediaWorkbench";
import type { MediaWorkbenchProps } from "@/features/media-studio/model";

export default function MediaStudio(props: MediaWorkbenchProps) {
  return <MediaWorkbench {...props} />;
}
