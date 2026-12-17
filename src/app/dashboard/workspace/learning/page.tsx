import { FlashcardFocusStudio } from "@/components/workspace/FlashcardFocusStudio";
import { WorkspaceSectionNav } from "@/components/workspace/WorkspaceSectionNav";

export default function LearningToolsPage() {
  return <><div className="mx-auto w-full max-w-7xl px-4 pt-5 sm:px-6 lg:px-8"><WorkspaceSectionNav active="learning" /></div><FlashcardFocusStudio /></>;
}
