import React from 'react';
import { BackHandler, Platform } from 'react-native';

// Multiplayer has its own lobby/invitation handling and is deliberately excluded.
const LOCAL_GAME_SCREENS = [
  'scopaGame', 'briscolaGame', 'snakeGame', 'blockGame', 'pongGame',
  'spacePatrolGame', 'campoMinatoGame', 'occhioGpgGame', 'cctvChallengeGame',
  'falsoAllarmeGame', 'pattugliaNotturnaGame', 'codiceRadioGame',
  'controlloTargaGame', 'mazzoChiaviGame', 'fineTurnoGame',
  'nonAddormentartiGame', 'sfidaColleghiGame', 'trovaAnomaliaGame',
];

export function useMinigameBack(screen, onExit, enabled = true) {
  const destination = screen === 'passatempo' ? 'strumenti'
    : LOCAL_GAME_SCREENS.includes(screen) ? 'passatempo' : null;
  // A new visit gets a new token; callbacks retained from an old visit stay inert.
  const visit = React.useMemo(() => ({ active: false, handled: false }), [screen, enabled]);
  React.useLayoutEffect(() => {
    visit.active = enabled && destination !== null;
    return () => { visit.active = false; };
  }, [visit, destination, enabled]);

  const back = React.useCallback(() => {
    if (!visit.active || visit.handled) return;
    visit.handled = true;
    onExit(destination);
  }, [visit, onExit, destination]);

  React.useEffect(() => {
    if (Platform.OS !== 'android' || !enabled || destination === null) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back, destination, enabled]);
  return back;
}

export function useGameTimers() {
  const timersRef = React.useRef(null);
  if (!timersRef.current) {
    let active = false;
    let generation = 0;
    const timeouts = new Set();
    const intervals = new Set();
    const timers = {
      timeout(callback, delay) {
        if (!active) return null;
        const scheduledGeneration = generation;
        const id = setTimeout(() => {
          if (!timeouts.delete(id) || !active || scheduledGeneration !== generation) return;
          callback();
        }, delay);
        timeouts.add(id);
        return id;
      },
      interval(callback, delay) {
        if (!active) return null;
        const scheduledGeneration = generation;
        const id = setInterval(() => {
          if (active && intervals.has(id) && scheduledGeneration === generation) callback();
        }, delay);
        intervals.add(id);
        return id;
      },
      clearTimeout(id) {
        timeouts.delete(id);
        clearTimeout(id);
      },
      clearInterval(id) {
        intervals.delete(id);
        clearInterval(id);
      },
      clearTimeouts() {
        timeouts.forEach(id => clearTimeout(id));
        timeouts.clear();
      },
      reset() {
        generation += 1;
        timers.clearTimeouts();
        intervals.forEach(id => clearInterval(id));
        intervals.clear();
      },
      activate() { active = true; },
      dispose() {
        active = false;
        timers.reset();
      },
    };
    timersRef.current = timers;
  }
  const timers = timersRef.current;
  React.useLayoutEffect(() => {
    timers.activate();
    return () => timers.dispose();
  }, [timers]);
  return timers;
}
