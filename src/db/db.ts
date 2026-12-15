import Dexie, { type Table } from 'dexie';
import type { Record } from '../types';

export class BabyTrackerDexie extends Dexie {
  records!: Table<Record, string>;
  pending!: Table<{id:string; token:string}, string>;
  cursors!: Table<{url:string; revision:number; at:number}, string>;

  constructor() {
    super('BabyTrackerDB');
    this.version(1).stores({
      records: 'id, type, timestamp' // Primary key is id, index on type and timestamp
    });
    this.version(2).stores({
      records: 'id, type, timestamp, subType'
    });
    this.version(3).stores({ pending: 'id', cursors: 'url' });
  }
}

export const db = new BabyTrackerDexie();
