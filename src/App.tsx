import { useEffect, useRef, useState } from 'react';
import { Game, preloadCharacter } from './game/Game';

type Direction = 'left' | 'right' | 'forward' | 'backward';

function getUnlockedLevel() {
  try {
    const saved = Number(localStorage.getItem('martins-brick-rush-unlocked'));
    return Number.isFinite(saved) ? Math.max(1, Math.min(100, Math.floor(saved))) : 1;
  } catch {
    return 1;
  }
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const held = useRef(new Set<Direction>());
  const requestedStartLevel = useRef<number | null>(null);

  const [characterReady, setCharacterReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [level, setLevel] = useState(1);
  const [unlocked, setUnlocked] = useState(getUnlockedLevel);
  const [message, setMessage] = useState('Collect coins. Avoid falling!');
  const [gameOver, setGameOver] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [levelComplete, setLevelComplete] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    preloadCharacter()
      .then(() => setCharacterReady(true))
      .catch((error) => {
        console.error('Character preload failed; using fallback:', error);
        setCharacterReady(true);
      });
  }, []);

  useEffect(() => {
    if (!started || !containerRef.current) return;

    const startLevel = requestedStartLevel.current ?? getUnlockedLevel();
    requestedStartLevel.current = null;
    setUnlocked(getUnlockedLevel());
    setLevel(startLevel);

    const game = new Game(containerRef.current, {
      onScore: setScore,
      onLives: setLives,
      onLevel: value => {
        setLevel(value);
        const highest = Math.max(getUnlockedLevel(), value);
        setUnlocked(highest);
        try {
          localStorage.setItem('martins-brick-rush-unlocked', String(highest));
        } catch {}
      },
      onMessage: setMessage,
      onGameOver: () => setGameOver(true),
      onGameComplete: () => setCompleted(true),
      onLevelComplete: () => setLevelComplete(true),
      onPause: setPaused
    }, startLevel);

    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
      held.current.clear();
    };
  }, [started]);

  function continueLevel() {
    gameRef.current?.continueToNextLevel();
    setLevelComplete(false);
  }

  function startGame() {
    const saved = getUnlockedLevel();
    requestedStartLevel.current = saved;
    setScore(0);
    setLives(3);
    setLevel(saved);
    setUnlocked(saved);
    setGameOver(false);
    setCompleted(false);
    setLevelComplete(false);
    setPaused(false);
    setStarted(true);
  }

  function newGame() {
    requestedStartLevel.current = 1;
    setScore(0);
    setLives(3);
    setLevel(1);
    setGameOver(false);
    setCompleted(false);
    setLevelComplete(false);
    setPaused(false);
    setStarted(true);
  }

  function goHome() {
    setUnlocked(getUnlockedLevel());
    setStarted(false);
    setGameOver(false);
    setCompleted(false);
    setLevelComplete(false);
    setPaused(false);
    held.current.clear();
  }

  function replay() {
    gameRef.current?.restart();
    setScore(0);
    setLives(3);
    setLevel(getUnlockedLevel());
    setGameOver(false);
    setCompleted(false);
    setLevelComplete(false);
    setPaused(false);
    held.current.clear();
    gameRef.current?.setMove(0, 0);
  }

  function updateDirections() {
    const directions = held.current;
    const x = (directions.has('right') ? 1 : 0) -
      (directions.has('left') ? 1 : 0);
    const forward = (directions.has('forward') ? 1 : 0) -
      (directions.has('backward') ? 1 : 0);
    gameRef.current?.setMove(x, forward);
  }

  function setDirection(direction: Direction, pressed: boolean) {
    if (pressed) held.current.add(direction);
    else held.current.delete(direction);
    updateDirections();
  }

  function directionButton(direction: Direction, label: string, symbol: string) {
    return (
      <button
        key={direction}
        type="button"
        className={`direction-button direction-${direction}`}
        aria-label={label}
        onContextMenu={e => e.preventDefault()}
        onPointerDown={e => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDirection(direction, true);
        }}
        onPointerUp={e => {
          e.preventDefault();
          setDirection(direction, false);
        }}
        onPointerCancel={() => setDirection(direction, false)}
        onLostPointerCapture={() => setDirection(direction, false)}
      >
        {symbol}
      </button>
    );
  }

  const showOverlay = gameOver || paused || completed || levelComplete;

  return (
    <main className="game-shell">
      <div className="game-world" ref={containerRef} />

      {started && (
        <>
          <header className="hud">
            <div className="hud-chip coin-chip">🪙 <span>{score}</span></div>
            <div className="hud-chip">❤️ <span>{lives}</span></div>
            <div className="hud-chip">🏆 <span>{level}/100</span></div>
            <button
              className="pause-button"
              onClick={() => gameRef.current?.togglePause()}
              aria-label="Pause game"
            >
              {paused ? '▶' : 'Ⅱ'}
            </button>
          </header>

          <div className="game-message">{message}</div>

          <div className="mobile-controls">
            <div className="direction-pad" aria-label="Movement controls">
              {directionButton('forward', 'Move forward', '▲')}
              {directionButton('left', 'Move left', '◀')}
              {directionButton('backward', 'Move backward', '▼')}
              {directionButton('right', 'Move right', '▶')}
            </div>

            <button
              className="jump-button"
              onPointerDown={e => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                gameRef.current?.pressJump();
              }}
              onPointerUp={e => e.preventDefault()}
              onPointerCancel={e => e.preventDefault()}
              onContextMenu={e => e.preventDefault()}
              aria-label="Jump"
            >
              JUMP
            </button>

          </div>

          <div className="control-hint">DRAG TO LOOK AROUND</div>
        </>
      )}

      {!started && (
        <section className="overlay home-overlay">
          <div className="home-card">
            <div className="hero-topline">
              <span className="live-dot" />
              3D PLATFORM ADVENTURE
              <span className="edition-label">100 LEVELS</span>
            </div>

            <div className="hero-art" aria-hidden="true">
              <div className="hero-orbit orbit-one" />
              <div className="hero-orbit orbit-two" />
              <div className="hero-block block-back">◆</div>
              <div className="hero-block block-front">🧱</div>
              <div className="hero-coin">✦</div>
            </div>

            <p className="eyebrow">THE ULTIMATE ROOFTOP CHALLENGE</p>
            <h1 className="hero-title">MARTINS<br /><span>BRICK RUSH</span></h1>
            <p className="hero-subtitle">
              Leap between daring platforms. Collect the coins. Conquer every level.
            </p>

            <div className="hero-stats">
              <div><strong>100</strong><span>LEVELS</span></div>
              <div><strong>3</strong><span>STARTING LIVES</span></div>
              <div><strong>∞</strong><span>ADVENTURE</span></div>
            </div>

            <div className="progress-panel">
              <div className="progress-heading">
                <span>YOUR ADVENTURE</span>
                <strong>LEVEL {unlocked} / 100</strong>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${unlocked}%` }} />
              </div>
              <p>Highest level unlocked</p>
            </div>

            <button
              className="primary-button hero-play-button"
              onClick={startGame}
              disabled={!characterReady}
            >
              {characterReady ? <>CONTINUE ADVENTURE <span>➜</span></> : 'PREPARING CHARACTER...'}
            </button>
            <button
              className="secondary-button new-game-button"
              onClick={newGame}
              disabled={!characterReady}
            >
              {characterReady ? 'START A NEW GAME' : 'PLEASE WAIT...'}
            </button>

            <div className="hero-footer">
              <span>✦ EXPLORE</span><span>✦ JUMP</span><span>✦ CONQUER</span>
            </div>
          </div>
        </section>
      )}

      {started && showOverlay && (
        <section className="overlay">
          <div className="menu-card small-card">
            <div className="game-logo">
              {completed || levelComplete ? '🎉' : gameOver ? '💥' : '⏸️'}
            </div>
            <h2>
              {completed ? '100 LEVELS COMPLETED!' :
                levelComplete ? `LEVEL ${level} CLEARED!` :
                gameOver ? 'GAME OVER' : 'GAME PAUSED'}
            </h2>
            <p className="menu-description">
              {completed
                ? `Legendary! You conquered all 100 levels and collected ${score} coins.`
                : levelComplete
                  ? `Amazing work! You conquered level ${level} and collected ${score} coins. Your next challenge is waiting!`
                  : gameOver
                  ? `You collected ${score} coins and reached level ${level}.`
                  : 'Take a breath. Your adventure is waiting.'}
            </p>
            <div className="overlay-actions">
              {gameOver || completed ? (
                <button className="primary-button" onClick={replay}>
                  PLAY AGAIN ↻
                </button>
              ) : levelComplete ? (
                <button className="primary-button next-level-button" onClick={continueLevel}>
                  NEXT LEVEL →
                </button>
              ) : (
                <button
                  className="primary-button"
                  onClick={() => gameRef.current?.togglePause()}
                >
                  RESUME ADVENTURE ▶
                </button>
              )}
              <button className="secondary-button home-button" onClick={goHome}>
                ⌂  BACK TO HOME
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
