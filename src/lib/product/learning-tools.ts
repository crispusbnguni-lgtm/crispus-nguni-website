export function focusEndAt(durationMinutes: number, nowMs = Date.now()) {
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 180) throw new RangeError("Focus duration must be a whole number from 1 to 180 minutes.");
  if (!Number.isFinite(nowMs)) throw new TypeError("Start time must be finite.");
  return nowMs + durationMinutes * 60_000;
}

export type FocusPhase = "focus" | "break";
export function nextFocusPhase(phase: FocusPhase): FocusPhase {
  return phase === "focus" ? "break" : "focus";
}

export function focusPhaseMinutes(phase: FocusPhase, focusMinutes: number, breakMinutes: number) {
  const duration = phase === "focus" ? focusMinutes : breakMinutes;
  if (!Number.isInteger(duration) || duration < 1 || duration > (phase === "focus" ? 180 : 60)) {
    throw new RangeError(phase === "focus" ? "Focus duration must be 1 to 180 whole minutes." : "Break duration must be 1 to 60 whole minutes.");
  }
  return duration;
}

export function remainingFocusSeconds(endAtMs: number, nowMs = Date.now()) {
  if (!Number.isFinite(endAtMs) || !Number.isFinite(nowMs)) throw new TypeError("Timer timestamps must be finite.");
  return Math.max(0, Math.ceil((endAtMs - nowMs) / 1000));
}

export function formatFocusTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Remaining time must be a nonnegative number.");
  const whole = Math.ceil(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}
