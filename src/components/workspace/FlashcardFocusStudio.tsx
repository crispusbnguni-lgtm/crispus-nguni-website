"use client";

import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";
import { focusEndAt, focusPhaseMinutes, formatFocusTime, nextFocusPhase, remainingFocusSeconds, type FocusPhase } from "@/lib/product/learning-tools";

type Card = { id: string; question: string; answer: string; status: "new" | "known" | "review" };
type Deck = { id: string; name: string; cards: Card[] };
function createId() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }

export function FlashcardFocusStudio() {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckName, setDeckName] = useState("");
  const [activeDeckId, setActiveDeckId] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [editing, setEditing] = useState(false);
  const [cardQuery, setCardQuery] = useState("");
  const [cardStatusFilter, setCardStatusFilter] = useState<"all" | Card["status"]>("all");
  const [reviewIndex, setReviewIndex] = useState(0);
  const [answerVisible, setAnswerVisible] = useState(false);
  const [duration, setDuration] = useState(25);
  const [breakDuration, setBreakDuration] = useState(5);
  const [phase, setPhase] = useState<FocusPhase>("focus");
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [endAt, setEndAt] = useState<number | null>(null);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const activeDeck = decks.find((deck) => deck.id === activeDeckId) ?? null;
  const knownCount = activeDeck?.cards.filter((item) => item.status === "known").length ?? 0;
  const reviewCount = activeDeck?.cards.filter((item) => item.status === "review").length ?? 0;
  const progress = useMemo(() => activeDeck?.cards.length ? `${knownCount} of ${activeDeck.cards.length} marked known` : "No cards in this deck yet.", [activeDeck, knownCount]);
  const visibleCards = useMemo(() => activeDeck?.cards.filter((item) => (cardStatusFilter === "all" || item.status === cardStatusFilter) && `${item.question} ${item.answer}`.toLowerCase().includes(cardQuery.trim().toLowerCase())) ?? [], [activeDeck, cardQuery, cardStatusFilter]);
  const card = visibleCards.length ? visibleCards[reviewIndex % visibleCards.length] : null;
  const activeDuration = phase === "focus" ? duration : breakDuration;

  useEffect(() => { setReviewIndex((index) => visibleCards.length ? index % visibleCards.length : 0); }, [visibleCards.length]);

  useEffect(() => {
    if (endAt === null) return;
    const tick = () => {
      const left = remainingFocusSeconds(endAt);
      setSecondsLeft(left);
      if (left === 0) { setEndAt(null); setCompleted(true); }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endAt]);

  function createDeck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = deckName.trim();
    if (!name) { setError("Enter a name for the deck."); return; }
    const deck = { id: createId(), name, cards: [] };
    setDecks((items) => [...items, deck]); setActiveDeckId(deck.id); setDeckName(""); setError(""); setReviewIndex(0);
  }
  function deleteActiveDeck() {
    if (!activeDeck || !window.confirm(`Delete the “${activeDeck.name}” deck and its ${activeDeck.cards.length} cards from this session?`)) return;
    const remaining = decks.filter((deck) => deck.id !== activeDeck.id);
    setDecks(remaining); setActiveDeckId(remaining[0]?.id ?? ""); setReviewIndex(0); setAnswerVisible(false); setEditing(false);
  }
  function addCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeDeck) return;
    if (!question.trim() || !answer.trim()) { setError("Add both a question and an answer."); return; }
    setDecks((items) => items.map((deck) => deck.id === activeDeck.id ? { ...deck, cards: [...deck.cards, { id: createId(), question: question.trim(), answer: answer.trim(), status: "new" }] } : deck));
    setQuestion(""); setAnswer(""); setError("");
  }
  function updateCard(cardId: string, key: "question" | "answer", value: string) {
    setDecks((items) => items.map((deck) => deck.id === activeDeckId ? { ...deck, cards: deck.cards.map((item) => item.id === cardId ? { ...item, [key]: value } : item) } : deck));
  }
  function classify(status: "known" | "review") {
    if (!activeDeck || !card) return;
    setDecks((items) => items.map((deck) => deck.id === activeDeck.id ? { ...deck, cards: deck.cards.map((item) => item.id === card.id ? { ...item, status } : item) } : deck));
    setReviewIndex((index) => (index + 1) % visibleCards.length); setAnswerVisible(false);
  }
  function moveReview(delta: -1 | 1) {
    if (!visibleCards.length) return;
    setReviewIndex((index) => (index + delta + visibleCards.length) % visibleCards.length);
    setAnswerVisible(false);
  }
  function handleReviewKeyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget || !card) return;
    if (event.key === " ") { event.preventDefault(); setAnswerVisible((value) => !value); }
    else if (event.key === "ArrowRight") { event.preventDefault(); moveReview(1); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); moveReview(-1); }
    else if (event.key === "1") { event.preventDefault(); if (answerVisible) classify("known"); else setAnswerVisible(true); }
    else if (event.key === "2") { event.preventDefault(); if (answerVisible) classify("review"); else setAnswerVisible(true); }
  }
  function startTimer(nextPhase: FocusPhase = "focus") {
    try { const minutes = focusPhaseMinutes(nextPhase, duration, breakDuration); setPhase(nextPhase); setSecondsLeft(minutes * 60); setEndAt(focusEndAt(minutes)); setCompleted(false); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Choose a valid duration."); }
  }
  function pauseTimer() {
    if (endAt === null) return;
    const left = remainingFocusSeconds(endAt);
    setSecondsLeft(left); setEndAt(null); setCompleted(left === 0);
  }
  function resumeTimer() {
    if (secondsLeft <= 0) { setCompleted(true); return; }
    setEndAt(Date.now() + secondsLeft * 1000); setCompleted(false);
  }
  function resetTimer() { setEndAt(null); setPhase("focus"); setSecondsLeft(duration * 60); setCompleted(false); }

  return <main className="mx-auto w-full max-w-7xl px-4 pb-20 pt-7 text-white sm:px-6 lg:px-8">
    <header className="mb-6"><p className="text-xs font-semibold uppercase tracking-[.2em] text-[#D9A441]">Learning tools</p><h1 className="mt-2 text-3xl font-semibold">Flashcards and focus</h1><p className="mt-2 text-sm text-white/55">Cards and timer are held in this page session only. They are not saved to your account or calendar.</p></header>
    {error && <p className="mb-4 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100" role="alert">{error}</p>}
    <div className="grid gap-5 lg:grid-cols-[1.25fr_.75fr]">
      <LiquidLensSurface radius={24} className="p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">Your flashcards</h2><p className="mt-1 text-xs text-white/45">Write your own question and answer. Nothing is generated for you.</p></div><span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/55">{progress}</span></div>
        <form onSubmit={createDeck} className="mt-4 flex flex-col gap-2 sm:flex-row"><label className="sr-only" htmlFor="new-deck">New deck name</label><input id="new-deck" value={deckName} onChange={(event) => setDeckName(event.target.value)} placeholder="Deck name" className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/20 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"/><button className="min-h-11 rounded-full border border-white/15 px-4 text-sm">Create deck</button></form>
        {decks.length > 0 && <div className="mt-4 flex flex-wrap items-end gap-2"><label className="grid min-w-48 flex-1 gap-1 text-xs text-white/50">Active deck<select value={activeDeckId} onChange={(event) => { setActiveDeckId(event.target.value); setReviewIndex(0); setAnswerVisible(false); }} className="min-h-11 rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white">{decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name} · {deck.cards.length} cards</option>)}</select></label><button type="button" onClick={deleteActiveDeck} className="min-h-11 rounded-xl border border-rose-200/20 px-3 text-xs text-rose-100">Delete deck</button></div>}
        {activeDeck && <>
          <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_12rem]"><label className="grid gap-1 text-xs text-white/50">Search this deck<input value={cardQuery} onChange={(event) => setCardQuery(event.target.value)} placeholder="Question or answer" className="min-h-10 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white" /></label><label className="grid gap-1 text-xs text-white/50">Review status<select value={cardStatusFilter} onChange={(event) => setCardStatusFilter(event.target.value as typeof cardStatusFilter)} className="min-h-10 rounded-xl border border-white/10 bg-slate-950 px-3 text-sm text-white"><option value="all">All cards</option><option value="new">Not reviewed</option><option value="known">Known</option><option value="review">Needs review</option></select></label></div>
          <form onSubmit={addCard} className="mt-4 grid gap-3 rounded-2xl border border-white/10 bg-black/10 p-3 sm:grid-cols-2"><label className="grid gap-1 text-xs text-white/55">Question<textarea value={question} onChange={(event) => setQuestion(event.target.value)} rows={3} maxLength={4000} className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white" /></label><label className="grid gap-1 text-xs text-white/55">Answer<textarea value={answer} onChange={(event) => setAnswer(event.target.value)} rows={3} maxLength={4000} className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white" /></label><button className="min-h-10 rounded-full bg-[#D9A441] px-4 text-sm font-semibold text-black sm:col-span-2">Add card</button></form>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Deck cards</h3><button type="button" onClick={() => { setEditing((value) => !value); setError(""); }} aria-pressed={editing} className="min-h-10 rounded-full border border-white/15 px-4 text-xs">{editing ? "Finish editing" : "Edit cards"}</button></div>
          <ul className="mt-3 grid gap-2">{visibleCards.map((item, index) => <li key={item.id} className="grid gap-2 rounded-xl border border-white/10 p-3 sm:grid-cols-[1fr_1fr_auto]">{editing ? <><label className="grid gap-1 text-xs text-white/45">Question<textarea value={item.question} maxLength={4000} onChange={(event) => updateCard(item.id, "question", event.target.value)} className="rounded-lg border border-white/10 bg-black/20 p-2 text-sm text-white" /></label><label className="grid gap-1 text-xs text-white/45">Answer<textarea value={item.answer} maxLength={4000} onChange={(event) => updateCard(item.id, "answer", event.target.value)} className="rounded-lg border border-white/10 bg-black/20 p-2 text-sm text-white" /></label></> : <><div><p className="text-xs text-white/40">Question {index + 1}</p><p className="mt-1 break-words text-sm">{item.question}</p><p className="mt-2 break-words text-xs text-white/55">{item.answer}</p></div><span className="self-start rounded-full border border-white/10 px-2.5 py-1 text-xs capitalize text-white/55">{item.status.replace("new", "not reviewed")}</span></>}<button type="button" onClick={() => { if (!window.confirm("Delete this card from the current session?")) return; setDecks((items) => items.map((deck) => deck.id === activeDeck.id ? { ...deck, cards: deck.cards.filter((entry) => entry.id !== item.id) } : deck)); setReviewIndex(0); setAnswerVisible(false); }} aria-label={`Delete card ${index + 1}`} className="min-h-9 rounded-full border border-rose-200/15 px-3 text-xs text-rose-100">Delete</button></li>)}{activeDeck.cards.length === 0 ? <li className="rounded-xl border border-dashed border-white/10 p-5 text-center text-sm text-white/45">Create a question and answer to start this deck.</li> : visibleCards.length === 0 ? <li className="rounded-xl border border-dashed border-white/10 p-5 text-center text-sm text-white/45">No cards match this search and status.</li> : null}</ul>
          {activeDeck.cards.length > 0 && <section className="mt-5 rounded-2xl border border-[#85cde6]/15 bg-[#85cde6]/[.04] p-4" aria-labelledby="review-title"><div className="flex flex-wrap justify-between gap-2"><div><h3 id="review-title" className="font-semibold">Review</h3><p className="mt-1 text-xs text-white/45">{reviewCount} marked for review</p></div><button type="button" onClick={() => { setReviewIndex(0); setAnswerVisible(false); }} className="min-h-9 rounded-full border border-white/10 px-3 text-xs">Reset review</button></div>{card && <div tabIndex={0} role="group" aria-label="Flashcard review" aria-keyshortcuts="Space ArrowLeft ArrowRight 1 2" onKeyDown={handleReviewKeyboard} className="mt-3 rounded-xl border border-white/10 bg-black/15 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]"><p className="text-xs uppercase tracking-wider text-[#85cde6]">Question · {reviewIndex + 1} of {visibleCards.length}</p><p className="mt-2 whitespace-pre-wrap break-words">{card.question}</p>{answerVisible && <p className="mt-4 whitespace-pre-wrap break-words border-t border-white/10 pt-3 text-white/75"><span className="block text-xs uppercase tracking-wider text-white/40">Answer</span>{card.answer}</p>}<p className="mt-3 text-[10px] text-white/35">Keyboard: focus this card, Space to reveal, ←/→ to move, 1 known, 2 review.</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => moveReview(-1)} aria-label="Previous flashcard" className="min-h-10 rounded-full border border-white/15 px-4 text-xs">Previous</button><button type="button" onClick={() => setAnswerVisible((value) => !value)} className="min-h-10 rounded-full border border-white/15 px-4 text-xs">{answerVisible ? "Hide answer" : "Reveal answer"}</button>{answerVisible && <><button type="button" onClick={() => classify("known")} className="min-h-10 rounded-full border border-emerald-200/25 px-4 text-xs text-emerald-100">I know this</button><button type="button" onClick={() => classify("review")} className="min-h-10 rounded-full border border-amber-200/25 px-4 text-xs text-amber-100">Review again</button></>}<button type="button" onClick={() => moveReview(1)} aria-label="Next flashcard" className="min-h-10 rounded-full border border-white/15 px-4 text-xs">Next</button></div></div>}</section>}
        </>}
      </LiquidLensSurface>
      <LiquidLensSurface radius={24} className="h-fit p-4 sm:p-6"><h2 className="text-xl font-semibold">Focus session</h2><p className="mt-1 text-xs leading-5 text-white/45">Timer uses the wall clock to recover from delayed browser callbacks. It does not record a study session.</p><label className="mt-5 grid gap-2 text-sm text-white/65">Focus duration (minutes)<input type="number" min={1} max={180} step={1} value={duration} disabled={endAt !== null} onChange={(event) => { const value = Number(event.target.value); setDuration(value); if (phase === "focus" && Number.isInteger(value) && value >= 1 && value <= 180) setSecondsLeft(value * 60); }} className="min-h-11 rounded-xl border border-white/15 bg-black/20 px-3 text-white disabled:opacity-50" /></label><label className="mt-3 grid gap-2 text-sm text-white/65">Break duration (minutes)<input type="number" min={1} max={60} step={1} value={breakDuration} disabled={endAt !== null} onChange={(event) => { const value = Number(event.target.value); setBreakDuration(value); if (phase === "break" && Number.isInteger(value) && value >= 1 && value <= 60) setSecondsLeft(value * 60); }} className="min-h-11 rounded-xl border border-white/15 bg-black/20 px-3 text-white disabled:opacity-50" /></label><div aria-live="off" role="timer" aria-label={`${phase === "focus" ? "Focus" : "Break"} timer, ${formatFocusTime(secondsLeft)} remaining`} className="my-6 text-center"><p className="font-mono text-6xl font-semibold tabular-nums tracking-tight">{formatFocusTime(secondsLeft)}</p><p className="mt-2 text-xs text-white/45">{completed ? `${phase === "focus" ? "Focus" : "Break"} complete` : endAt !== null ? `${phase === "focus" ? "Focus" : "Break"} in progress` : secondsLeft < activeDuration * 60 ? "Paused" : `${phase === "focus" ? "Focus" : "Break"} ready`}</p></div><div className="flex flex-wrap justify-center gap-2">{endAt === null ? <button type="button" onClick={() => { if (completed) startTimer(nextFocusPhase(phase)); else if (secondsLeft < activeDuration * 60) resumeTimer(); else startTimer(phase); }} className="min-h-11 rounded-full bg-[#D9A441] px-5 text-sm font-semibold text-black">{completed ? `Start ${nextFocusPhase(phase)}` : secondsLeft < activeDuration * 60 ? "Resume" : `Start ${phase}`}</button> : <button type="button" onClick={pauseTimer} className="min-h-11 rounded-full border border-white/15 px-5 text-sm">Pause</button>}<button type="button" onClick={resetTimer} className="min-h-11 rounded-full border border-white/15 px-5 text-sm">Reset</button></div></LiquidLensSurface>
    </div>
  </main>;
}
