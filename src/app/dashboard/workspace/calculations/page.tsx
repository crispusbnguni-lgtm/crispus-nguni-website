import { FormulaWorkspace } from "@/components/workspace/FormulaWorkspace";
import { WorkspaceSectionNav } from "@/components/workspace/WorkspaceSectionNav";

export default function CalculationsPage() {
  return <><div className="mx-auto w-full max-w-7xl px-4 pt-5 sm:px-6 lg:px-8"><WorkspaceSectionNav active="calculations" /></div><FormulaWorkspace /></>;
}
