// Mesas = salas. Assentos, códigos privados, matchmaking e ciclo de vida das partidas.
// Toda regra de jogo vem de GAMES[kind] (shared); aqui só orquestramos quem pode agir e quando.
import { randomInt } from 'node:crypto';
import {
  GAMES,
  GAME_LABEL,
  INTERACT_DIST,
  TABLES,
  seatPos,
  visualSeat,
  type GameEvent,
  type GameKind,
  type GameModule,
  type RoomConfig,
  type TableDef,
  type TableState,
} from '@bar/shared';

export interface Seated {
  id: string;
  name: string;
  x: number;
  z: number;
  rot: number;
  anim: string;
  tableId: string | null;
  seat: number | null;
  watching: string | null;
}

export interface TableHooks {
  changed(): void;
  /** envia a visão do jogo para os interessados da mesa */
  sendViews(t: Table): void;
  event(e: GameEvent): void;
  place(p: Seated): void;
}

export const TURN_MS = 30_000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Game {
  module: GameModule<any, any, any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  state: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  order: string[]; // ids na ordem dos assentos do jogo
}

export class Table {
  seats: (string | null)[];
  ready: boolean[];
  capacity: number;
  isPrivate = false;
  code: string | null = null;
  spectators = true;
  watchers = new Set<string>();
  host: string | null = null;
  config: RoomConfig | null = null;
  game: Game | null = null;
  turnDeadline: number | null = null;
  timer: NodeJS.Timeout | null = null;

  constructor(public def: TableDef) {
    this.seats = Array(def.seats).fill(null);
    this.ready = Array(def.seats).fill(false);
    this.capacity = def.seats;
  }

  get seatedCount() {
    return this.seats.filter(Boolean).length;
  }

  status(): TableState['status'] {
    if (this.game) return 'jogando';
    return this.seatedCount || this.isPrivate ? 'aguardando' : 'livre';
  }

  state(): TableState {
    return {
      id: this.def.id,
      status: this.status(),
      seats: [...this.seats],
      ready: [...this.ready],
      capacity: this.capacity,
      isPrivate: this.isPrivate,
      spectators: this.spectators,
      watchers: this.watchers.size,
      hostId: this.host,
      config: this.config,
      turnDeadline: this.turnDeadline,
    };
  }

  gameSeat(id: string) {
    return this.game ? this.game.order.indexOf(id) : -1;
  }
}

export class Tables {
  map = new Map(TABLES.map((d) => [d.id, new Table(d)]));
  constructor(
    private hooks: TableHooks,
    private lookup: (id: string) => Seated | undefined,
  ) {}

  all() {
    return [...this.map.values()].map((t) => t.state());
  }

  get(id: string) {
    return this.map.get(id);
  }

  // ------------------------------------------------------------ desenvolvimento: sobreviver a reinícios do servidor
  /** Estado serializável das mesas (o estado dos jogos já é JSON puro). */
  snapshot() {
    return [...this.map.values()].map((t) => ({
      id: t.def.id,
      seats: t.seats,
      ready: t.ready,
      capacity: t.capacity,
      isPrivate: t.isPrivate,
      code: t.code,
      spectators: t.spectators,
      watchers: [...t.watchers],
      host: t.host,
      config: t.config,
      game: t.game ? { state: t.game.state, order: t.game.order } : null,
    }));
  }

  /** Restaura as mesas e rearma os timers das partidas em andamento. */
  restore(list: ReturnType<Tables['snapshot']>) {
    for (const d of list) {
      const t = this.map.get(d.id);
      if (!t) continue;
      Object.assign(t, {
        seats: d.seats, ready: d.ready, capacity: d.capacity, isPrivate: d.isPrivate, code: d.code,
        spectators: d.spectators, watchers: new Set(d.watchers), host: d.host, config: d.config,
      });
      const mod = GAMES[t.def.kind];
      if (d.game && mod) {
        t.game = { module: mod, state: d.game.state, order: d.game.order };
        this.afterChange(t);
      }
    }
  }

  // ------------------------------------------------------------ entrada / saída
  sit(p: Seated, tableId: string, opts: { code?: string; skipDistance?: boolean } = {}): string | number {
    const t = this.map.get(tableId);
    if (!t) return 'Mesa não existe.';
    if (!GAMES[t.def.kind]) return `${GAME_LABEL[t.def.kind]} ainda está em construção.`;
    if (!opts.skipDistance && Math.hypot(p.x - t.def.x, p.z - t.def.z) > INTERACT_DIST + 0.5)
      return 'Chegue mais perto da mesa.';
    if (t.isPrivate && opts.code !== t.code && !t.seats.includes(p.id)) return 'Mesa reservada — precisa do código.';
    if (t.game && !t.seats.includes(p.id)) return 'Partida em andamento. Dá pra assistir!';
    const already = t.seats.indexOf(p.id);
    if (already >= 0) return already;
    const seat = t.seats.findIndex((s, i) => s === null && i < t.capacity);
    if (seat < 0) return 'Mesa cheia.';

    this.leave(p, false);
    t.seats[seat] = p.id;
    t.ready[seat] = false;
    t.host ??= p.id;
    const pos = seatPos(t.def, visualSeat(t.def, t.capacity, seat));
    Object.assign(p, { x: pos.x, z: pos.z, rot: pos.rot, anim: t.def.kind === 'sinuca' ? 'idle' : 'sit', tableId: t.def.id, seat, watching: null });
    this.hooks.place(p);
    this.hooks.changed();
    return seat;
  }

  watch(p: Seated, tableId: string): string | null {
    const t = this.map.get(tableId);
    if (!t) return 'Mesa não existe.';
    if (!t.spectators) return 'Esta sala não aceita espectadores.';
    if (Math.hypot(p.x - t.def.x, p.z - t.def.z) > INTERACT_DIST + 1.5) return 'Chegue mais perto da mesa.';
    this.leave(p, false);
    t.watchers.add(p.id);
    p.watching = tableId;
    this.hooks.place(p);
    this.hooks.changed();
    return null;
  }

  leave(p: Seated, notify = true) {
    if (p.watching) {
      this.map.get(p.watching)?.watchers.delete(p.id);
      p.watching = null;
    }
    const t = p.tableId ? this.map.get(p.tableId) : undefined;
    if (t && p.seat !== null) {
      if (t.game && t.gameSeat(p.id) >= 0) this.abort(t, `${p.name} levantou da mesa. Partida encerrada.`);
      t.seats[p.seat] = null;
      t.ready[p.seat] = false;
      const pos = seatPos(t.def, visualSeat(t.def, t.capacity, p.seat));
      // sai um passo para trás da cadeira
      p.x = pos.x + Math.sin(pos.rot + Math.PI) * 0.7;
      p.z = pos.z + Math.cos(pos.rot + Math.PI) * 0.7;
      p.anim = 'idle';
      if (t.host === p.id) t.host = t.seats.find(Boolean) ?? null;
      if (!t.seatedCount) this.reset(t);
    }
    p.tableId = null;
    p.seat = null;
    if (notify) {
      this.hooks.place(p);
      this.hooks.changed();
    }
  }

  setReady(p: Seated, ready: boolean) {
    const t = p.tableId ? this.map.get(p.tableId) : undefined;
    if (!t || p.seat === null || t.game) return;
    t.ready[p.seat] = ready;
    this.tryStart(t);
    this.hooks.changed();
  }

  // ------------------------------------------------------------ salas privadas / matchmaking
  createPrivate(p: Seated, kind: GameKind, raw: RoomConfig): string | { tableId: string; seat: number; code: string } {
    const mod = GAMES[kind];
    if (!mod) return `${GAME_LABEL[kind]} ainda está em construção.`;
    const t = [...this.map.values()].find((x) => x.def.kind === kind && x.status() === 'livre');
    if (!t) return `Todas as mesas de ${GAME_LABEL[kind]} estão ocupadas agora.`;
    const asked = Math.floor(Number(raw?.players) || 0);
    const players = mod.playerCounts.includes(asked) ? asked : mod.playerCounts[0];
    const cfg = mod.parseConfig(raw, players);
    t.isPrivate = true;
    t.code = this.newCode();
    t.capacity = players;
    t.spectators = raw?.spectators !== false;
    t.config = { ...cfg, spectators: t.spectators };
    const seat = this.sit(p, t.def.id, { code: t.code, skipDistance: true });
    if (typeof seat === 'string') {
      this.reset(t);
      return seat;
    }
    return { tableId: t.def.id, seat, code: t.code };
  }

  joinCode(p: Seated, raw: string): string | { tableId: string; seat: number } {
    const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = [...this.map.values()].find((x) => x.code === code);
    if (!t) return 'Código não encontrado. Confere com quem te convidou.';
    const seat = this.sit(p, t.def.id, { code, skipDistance: true });
    return typeof seat === 'string' ? seat : { tableId: t.def.id, seat };
  }

  findMatch(p: Seated, kind: GameKind): string | { tableId: string; seat: number } {
    if (!GAMES[kind]) return `${GAME_LABEL[kind]} ainda está em construção.`;
    const open = [...this.map.values()]
      .filter((t) => t.def.kind === kind && !t.isPrivate && !t.game && t.seatedCount < t.capacity)
      .sort((a, b) => b.seatedCount - a.seatedCount); // completa primeiro as mesas com gente esperando
    for (const t of open) {
      const seat = this.sit(p, t.def.id, { skipDistance: true });
      if (typeof seat === 'number') {
        // matchmaking já marca como pronto: a partida começa assim que houver gente suficiente
        this.setReady(p, true);
        return { tableId: t.def.id, seat };
      }
    }
    return `Nenhuma mesa de ${GAME_LABEL[kind]} livre agora. Tenta de novo em instantes.`;
  }

  private newCode() {
    let c: string;
    do c = Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while ([...this.map.values()].some((t) => t.code === c));
    return c;
  }

  // ------------------------------------------------------------ partida
  private tryStart(t: Table) {
    const mod = GAMES[t.def.kind];
    if (!mod || t.game) return;
    const ids = t.seats.filter((s): s is string => !!s);
    const allReady = t.seats.every((s, i) => !s || t.ready[i]);
    const enough = t.isPrivate ? ids.length === t.capacity : mod.playerCounts.includes(ids.length);
    if (!allReady || !enough) return;
    const cfg = mod.parseConfig(t.config ?? {}, ids.length);
    t.game = { module: mod, state: mod.create(cfg, randomInt(2 ** 31)), order: ids };
    this.hooks.event({ tableId: t.def.id, type: 'start', text: `Começou a partida na mesa ${t.def.label}!` });
    this.afterChange(t);
  }

  act(p: Seated, action: unknown): string | null {
    const t = p.tableId ? this.map.get(p.tableId) : undefined;
    if (!t?.game) return 'Você não está em uma partida.';
    const seat = t.gameSeat(p.id);
    if (seat < 0) return 'Você não está nesta partida.';
    if (typeof action !== 'object' || !action) return 'Ação inválida.';
    const err = t.game.module.act(t.game.state, seat, action);
    if (err) return err;
    this.afterChange(t, p.name);
    return null;
  }

  /** Reagenda timers, envia estados e eventos depois de qualquer mudança no jogo. */
  private afterChange(t: Table, by?: string) {
    const g = t.game!;
    if (t.timer) clearTimeout(t.timer);
    t.timer = null;
    t.turnDeadline = null;
    const s = g.state;

    const nameOf = (seat: number) => this.lookup(g.order[seat])?.name ?? 'Alguém';
    const out = g.module.outcome(s, nameOf);
    const ids = (seats: number[]) => seats.map((i) => g.order[i]);
    const result = out && { winners: ids(out.winners), losers: g.order.filter((id) => !ids(out.winners).includes(id)) };

    if (g.module.over(s)) {
      this.hooks.event({ tableId: t.def.id, type: 'matchOver', by, text: out?.text ?? 'Fim de partida.', ...result });
      this.hooks.sendViews(t);
      // revanche: volta para "aguardando" com os mesmos jogadores
      t.timer = setTimeout(() => this.finish(t), 10_000);
    } else {
      let wait = g.module.advanceIn(s);
      if (wait !== null && process.env.ADVANCE_MS) wait = Number(process.env.ADVANCE_MS); // testes
      if (wait !== null) {
        this.hooks.event({ tableId: t.def.id, type: 'handOver', by, text: out?.text ?? 'Fim da rodada.', ...result });
        t.timer = setTimeout(() => {
          g.module.advance(s);
          this.afterChange(t);
        }, wait);
      } else {
        const turn = g.module.turn(s);
        if (turn !== null) {
          t.turnDeadline = Date.now() + TURN_MS;
          t.timer = setTimeout(() => {
            if (!t.game) return;
            g.module.act(s, turn, g.module.auto(s, turn));
            this.afterChange(t, this.lookup(g.order[turn])?.name);
          }, TURN_MS);
        }
        if (by) this.hooks.event({ tableId: t.def.id, type: 'play', by, text: '' });
      }
      this.hooks.sendViews(t);
    }
    this.hooks.changed();
  }

  private finish(t: Table) {
    t.game = null;
    t.timer = null;
    t.turnDeadline = null;
    t.ready.fill(false);
    this.hooks.sendViews(t);
    this.hooks.changed();
  }

  private abort(t: Table, text: string) {
    if (t.timer) clearTimeout(t.timer);
    this.hooks.event({ tableId: t.def.id, type: 'aborted', text });
    this.finish(t);
  }

  private reset(t: Table) {
    if (t.timer) clearTimeout(t.timer);
    Object.assign(t, { isPrivate: false, code: null, spectators: true, host: null, config: null, game: null, timer: null, turnDeadline: null });
    t.capacity = t.def.seats;
    t.ready.fill(false);
  }
}



