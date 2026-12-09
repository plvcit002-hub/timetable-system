import type { Model, TimeOption } from "./model";

/**
 * Mutable assignment state with O(1) occupancy lookups.
 * meeting -> (option index, room index); section -> teacher index.
 */
export class State {
  m: Model;
  S: number;
  opt: Int32Array; // option index per meeting, -1 = unassigned
  room: Int32Array; // room index per meeting, -1 = none
  teacher: Int32Array; // teacher per section
  teacherAt: Int32Array; // T*S -> meeting
  roomAt: Int32Array; // R*S -> meeting
  slotMeetings: number[][]; // S -> meetings present
  load: Float64Array; // teacher hours
  teacherSections: Set<number>[];

  constructor(m: Model) {
    this.m = m;
    this.S = m.slots.length;
    this.opt = new Int32Array(m.meetings.length).fill(-1);
    this.room = new Int32Array(m.meetings.length).fill(-1);
    this.teacher = new Int32Array(m.sections.length).fill(-1);
    this.teacherAt = new Int32Array(Math.max(1, m.teachers.length * this.S)).fill(-1);
    this.roomAt = new Int32Array(Math.max(1, m.rooms.length * this.S)).fill(-1);
    this.slotMeetings = m.slots.map(() => []);
    this.load = new Float64Array(m.teachers.length);
    m.teacherFixedLoad.forEach((h, i) => (this.load[i] = h));
    this.teacherSections = m.teachers.map(() => new Set<number>());
  }

  option(mi: number): TimeOption | null {
    const o = this.opt[mi];
    if (o < 0) return null;
    const mt = this.m.meetings[mi];
    return mt.fixed ? mt.fixed.option : mt.options[o];
  }

  setTeacher(si: number, ti: number) {
    const sec = this.m.sections[si];
    const old = this.teacher[si];
    if (old === ti) return;
    // remove occupancy of assigned meetings
    const assigned = sec.meetings.filter((mi) => this.opt[mi] >= 0);
    for (const mi of assigned) this.markTeacher(mi, old, -1);
    if (old >= 0) {
      this.load[old] -= sec.hours;
      this.teacherSections[old].delete(si);
    }
    this.teacher[si] = ti;
    if (ti >= 0) {
      this.load[ti] += sec.hours;
      this.teacherSections[ti].add(si);
    }
    for (const mi of assigned) this.markTeacher(mi, ti, mi);
  }

  private markTeacher(mi: number, ti: number, val: number) {
    if (ti < 0) return;
    const o = this.option(mi)!;
    for (const s of o.slots) {
      const k = ti * this.S + s;
      if (val === -1) {
        if (this.teacherAt[k] === mi) this.teacherAt[k] = -1;
      } else this.teacherAt[k] = val;
    }
  }

  assign(mi: number, oi: number, ri: number) {
    if (this.opt[mi] >= 0) this.unassign(mi);
    this.opt[mi] = oi;
    this.room[mi] = ri;
    const o = this.option(mi)!;
    const ti = this.teacher[this.m.meetings[mi].section];
    for (const s of o.slots) {
      if (ti >= 0) this.teacherAt[ti * this.S + s] = mi;
      if (ri >= 0) this.roomAt[ri * this.S + s] = mi;
      this.slotMeetings[s].push(mi);
    }
  }

  unassign(mi: number) {
    const o = this.option(mi);
    if (!o) return;
    const ti = this.teacher[this.m.meetings[mi].section];
    const ri = this.room[mi];
    for (const s of o.slots) {
      if (ti >= 0 && this.teacherAt[ti * this.S + s] === mi) this.teacherAt[ti * this.S + s] = -1;
      if (ri >= 0 && this.roomAt[ri * this.S + s] === mi) this.roomAt[ri * this.S + s] = -1;
      const arr = this.slotMeetings[s];
      const p = arr.indexOf(mi);
      if (p >= 0) arr.splice(p, 1);
    }
    this.opt[mi] = -1;
    this.room[mi] = -1;
  }

  /** building index of a meeting (-1 unknown) */
  building(mi: number): number {
    const r = this.room[mi];
    return r >= 0 ? this.m.roomBuilding[r] : -1;
  }

  /**
   * Returns the set of meetings that would conflict with placing `mi` at (o, ri) taught by ti,
   * or null when the placement is statically impossible (teacher unavailable, reserved window, fixed clash).
   */
  conflicts(mi: number, o: TimeOption, ri: number, ti: number, travelHard: boolean): number[] | null {
    const m = this.m;
    const mt = m.meetings[mi];
    const sec = m.sections[mt.section];
    const out: number[] = [];
    const add = (x: number) => {
      if (x === mi || x < 0) return true;
      if (m.meetings[x].fixed) return false;
      if (!out.includes(x)) out.push(x);
      return true;
    };
    for (const s of o.slots) {
      if (ti >= 0) {
        if (m.teacherBlocked[ti * this.S + s]) return null;
        if (!add(this.teacherAt[ti * this.S + s])) return null;
      }
      if (!sec.activity && m.input.settings.activity.reserveForAll && m.activityWindowSlot[s]) return null;
      if (ri >= 0 && !add(this.roomAt[ri * this.S + s])) return null;
      for (const x of this.slotMeetings[s]) {
        if (x === mi) continue;
        if (m.adjacency[mt.section * m.nSec + m.meetings[x].section] && !add(x)) return null;
      }
    }
    if (travelHard && ri >= 0) {
      const b = m.roomBuilding[ri];
      if (b >= 0) {
        for (const nb of this.neighbours(mi, o)) {
          if (!m.adjacency[mt.section * m.nSec + m.meetings[nb.mi].section]) continue;
          const b2 = this.building(nb.mi);
          if (b2 < 0 || b2 === b) continue;
          if (m.walk[b][b2] > nb.gap + m.input.settings.passingMinutes && !add(nb.mi)) return null;
        }
      }
    }
    return out;
  }

  /** meetings ending right before / starting right after option o (same day), with gap minutes. */
  neighbours(mi: number, o: TimeOption): { mi: number; gap: number }[] {
    const list = this.m.slotsByDay.get(o.day)!;
    const first = o.slots[0];
    const last = o.slots[o.slots.length - 1];
    const res: { mi: number; gap: number }[] = [];
    const pos = list.findIndex((s) => s.idx === first);
    const posL = list.findIndex((s) => s.idx === last);
    if (pos > 0) {
      const prev = list[pos - 1];
      for (const x of this.slotMeetings[prev.idx]) if (x !== mi) res.push({ mi: x, gap: o.start - prev.end });
    }
    if (posL >= 0 && posL < list.length - 1) {
      const nx = list[posL + 1];
      for (const x of this.slotMeetings[nx.idx]) if (x !== mi) res.push({ mi: x, gap: nx.start - o.end });
    }
    return res;
  }

  snapshot() {
    return { opt: Int32Array.from(this.opt), room: Int32Array.from(this.room), teacher: Int32Array.from(this.teacher) };
  }

  restore(snap: { opt: Int32Array; room: Int32Array; teacher: Int32Array }) {
    for (let i = 0; i < this.opt.length; i++) if (this.opt[i] >= 0 && !this.m.meetings[i].fixed) this.unassign(i);
    this.m.sections.forEach((s, si) => {
      if (!s.isFixed) this.setTeacher(si, snap.teacher[si]);
    });
    for (let i = 0; i < snap.opt.length; i++) if (snap.opt[i] >= 0 && !this.m.meetings[i].fixed) this.assign(i, snap.opt[i], snap.room[i]);
  }
}
