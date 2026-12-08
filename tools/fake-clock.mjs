// Fausse horloge pour les tests d'animation : aucun vrai minuteur, le temps n'avance que
// sur demande. Passe setTimeoutRef/clearTimeoutRef aux fabriques injectables.
export function makeClock() {
  let now = 0, nextId = 1;
  const timers = new Map();
  return {
    setTimeoutRef: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeoutRef: id => { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = target;
    },
    pending: () => timers.size,
  };
}
