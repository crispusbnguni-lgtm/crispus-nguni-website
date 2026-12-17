import { AcademicSessionProvider } from "@/components/workspace/AcademicSessionProvider";

/** Shares volatile goal/result state when navigating between the academic tools. */
export default function AcademicToolsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <AcademicSessionProvider>{children}</AcademicSessionProvider>;
}
