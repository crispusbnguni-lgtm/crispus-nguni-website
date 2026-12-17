export type AcademicPlannerSection =
  | "overview"
  | "courses"
  | "assignments"
  | "exams"
  | "study"
  | "timetable";

const sharedCoursePaths = ["years", "terms", "courses"] as const;

export function academicPlannerRequestPaths(section: AcademicPlannerSection) {
  switch (section) {
    case "overview":
      return [
        "overview", "preferences", ...sharedCoursePaths, "assignments", "exams",
        "study", "timetable", "calendar",
      ];
    case "courses":
      return [...sharedCoursePaths];
    case "assignments":
    case "exams":
    case "study":
      return [...sharedCoursePaths, section, "tasks", "projects"];
    case "timetable":
      return ["overview", "courses", "timetable", "calendar"];
  }
}
