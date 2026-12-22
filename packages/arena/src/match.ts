// Maç saati ve takım skoru: geri sayım → oyun → bitti. Hedef puana varan kazanır; süre bitince önde
// olan kazanır, beraberlikte bir sonraki puanı alan (altın puan).
import type { Side } from './teams';

export interface MatchRules {
  countdown: number;
  time: number;
  target: number;
}

export class Match {
  phase: 'countdown' | 'play' | 'over' = 'countdown';
  /** Sayımda ve oyunda kalan süre (sn). */
  left: number;
  score: [number, number] = [0, 0];
  /** Süre berabere bitti, sıradaki puan maçı bitirir. */
  golden = false;
  winner: Side | null = null;

  constructor(readonly rules: MatchRules) {
    this.left = rules.countdown;
  }

  /** Bir adım; faz değiştiyse ya da altın puana girildiyse adını döner. */
  step(dt: number): 'play' | 'golden' | 'over' | null {
    if (this.phase === 'over' || this.golden) return null;
    this.left = Math.max(0, this.left - dt);
    if (this.left > 0) return null;
    if (this.phase === 'countdown') {
      this.phase = 'play';
      this.left = this.rules.time;
      return 'play';
    }
    if (this.score[0] === this.score[1]) {
      this.golden = true;
      return 'golden';
    }
    this.finish(this.score[0] > this.score[1] ? 0 : 1);
    return 'over';
  }

  add(side: Side, n = 1) {
    if (this.phase !== 'play') return;
    this.score[side] += n;
    if (this.golden || this.score[side] >= this.rules.target) this.finish(side);
  }

  private finish(side: Side) {
    this.phase = 'over';
    this.winner = side;
  }
}
