"use client";

import { createContext, useCallback, useContext, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { TrackerAssessment, TrackerCourse, TrackerGoal } from "@/lib/academic-grades-tracker-core";

export type AcademicYear = { id: string; name: string; startsOn: string; endsOn: string; isCurrent: boolean };
export type AcademicTerm = { id: string; academicYearId: string; name: string; startsOn: string; endsOn: string; isCurrent: boolean };
type ApiCourse = Omit<TrackerCourse, "credits"> & { credits: number | string | null };
type ApiResponse<T> = { success?: boolean; data?: T; message?: string };

type AcademicSessionValue = {
  years: AcademicYear[];
  terms: AcademicTerm[];
  courses: TrackerCourse[];
  yearId: string;
  setYearId: Dispatch<SetStateAction<string>>;
  termId: string;
  setTermId: Dispatch<SetStateAction<string>>;
  courseId: string;
  setCourseId: Dispatch<SetStateAction<string>>;
  assessments: TrackerAssessment[];
  setAssessments: Dispatch<SetStateAction<TrackerAssessment[]>>;
  goals: TrackerGoal[];
  setGoals: Dispatch<SetStateAction<TrackerGoal[]>>;
  goalHistory: TrackerGoal[];
  setGoalHistory: Dispatch<SetStateAction<TrackerGoal[]>>;
  loading: boolean;
  error: string;
  setError: Dispatch<SetStateAction<string>>;
  loadWorkspace: (force?: boolean) => Promise<void>;
};

const AcademicSessionContext = createContext<AcademicSessionValue | null>(null);

async function readRows<T>(resource: string): Promise<T[]> {
  const path = `/api/dashboard/workspace/academics/${resource}`;
  let response: Response;
  try {
    response = await fetch(path, { cache: "no-store", credentials: "same-origin" });
  } catch {
    throw new Error(`Could not reach ${path}.`);
  }
  const json = await response.json().catch(() => null) as ApiResponse<T[]> | null;
  if (!response.ok || !json?.success || !Array.isArray(json.data)) {
    throw new Error(`${json?.message || "Unable to load your academic workspace."} (HTTP ${response.status} · ${path})`);
  }
  return json.data;
}

export function AcademicSessionProvider({ children }: { children: ReactNode }) {
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [courses, setCourses] = useState<TrackerCourse[]>([]);
  const [yearId, setYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [assessments, setAssessments] = useState<TrackerAssessment[]>([]);
  const [goals, setGoals] = useState<TrackerGoal[]>([]);
  const [goalHistory, setGoalHistory] = useState<TrackerGoal[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const loaded = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);

  const loadWorkspace = useCallback((force = false) => {
    if (loaded.current && !force) return Promise.resolve();
    if (inFlight.current) return inFlight.current;

    setLoading(true);
    setError("");
    const request = Promise.all([
      readRows<AcademicYear>("years"),
      readRows<AcademicTerm>("terms"),
      readRows<ApiCourse>("courses"),
    ]).then(([yearRows, termRows, courseRows]) => {
      const normalizedCourses = courseRows.map((course) => ({ ...course, credits: course.credits === null ? null : Number(course.credits) }));
      setYears(yearRows);
      setTerms(termRows);
      setCourses(normalizedCourses);
      const preferredYear = yearRows.find((row) => row.isCurrent) ?? yearRows[0];
      const resolvedYearId = yearRows.some((row) => row.id === yearId) ? yearId : preferredYear?.id ?? "";
      const preferredTerm = termRows.find((row) => row.isCurrent && row.academicYearId === resolvedYearId);
      const resolvedTermId = termRows.some((row) => row.id === termId && row.academicYearId === resolvedYearId) ? termId : preferredTerm?.id ?? "";
      const preferredCourse = normalizedCourses.find((row) => row.id === courseId && row.academicYearId === resolvedYearId)
        ?? normalizedCourses.find((row) => row.academicYearId === resolvedYearId);
      setYearId(resolvedYearId);
      setTermId(resolvedTermId);
      setCourseId(preferredCourse?.id ?? "");
      loaded.current = true;
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Unable to load academic workspace.");
    }).finally(() => {
      inFlight.current = null;
      setLoading(false);
    });
    inFlight.current = request;
    return request;
  }, [courseId, termId, yearId]);

  return (
    <AcademicSessionContext.Provider value={{
      years, terms, courses, yearId, setYearId, termId, setTermId, courseId, setCourseId,
      assessments, setAssessments, goals, setGoals, goalHistory, setGoalHistory,
      loading, error, setError, loadWorkspace,
    }}>
      {children}
    </AcademicSessionContext.Provider>
  );
}

export function useAcademicSession() {
  const value = useContext(AcademicSessionContext);
  if (!value) throw new Error("AcademicSessionProvider must wrap the academic workspace.");
  return value;
}
