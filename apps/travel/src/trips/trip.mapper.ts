import { toDateOnly, toNumber } from '@triply/common';
import type { Prisma } from '../generated/prisma/client.js';

type Decimalish = { toNumber(): number } | null;

export interface StepRow {
  id: string;
  sequence: number;
  type: string;
  activityId: string | null;
  startTime: Date | null;
  endTime: Date | null;
  status: string;
  notes: string | null;
}

export const stepOut = (s: StepRow) => ({
  id: s.id,
  sequence: s.sequence,
  type: s.type,
  activityId: s.activityId,
  startTime: s.startTime,
  endTime: s.endTime,
  status: s.status,
  notes: s.notes,
});

export const tripSummary = (t: { id: string; title: string | null; status: string; startDate: Date; endDate: Date }) => ({
  id: t.id,
  title: t.title,
  status: t.status,
  startDate: toDateOnly(t.startDate),
  endDate: toDateOnly(t.endDate),
});

export const TRIP_DETAIL_INCLUDE = {
  days: { orderBy: { dayIndex: 'asc' as const }, include: { steps: { orderBy: { sequence: 'asc' as const } } } },
  transports: { orderBy: [{ departsAt: 'asc' as const }, { createdAt: 'asc' as const }] },
  bookings: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.TripInclude;

export const tripDetail = (t: {
  id: string;
  title: string | null;
  status: string;
  startDate: Date;
  endDate: Date;
  budget: Decimalish;
  transportMode: string | null;
  days: { dayIndex: number; date: Date; steps: StepRow[] }[];
  transports: { leg: string; mode: string; departsAt: Date | null; arrivesAt: Date | null }[];
  bookings: { id: string; category: string; status: string; referenceCode: string | null }[];
}) => ({
  ...tripSummary(t),
  budget: toNumber(t.budget),
  transportMode: t.transportMode,
  days: t.days.map((d) => ({ dayIndex: d.dayIndex, date: toDateOnly(d.date), steps: d.steps.map(stepOut) })),
  transport: t.transports.map((x) => ({ leg: x.leg, mode: x.mode, departsAt: x.departsAt, arrivesAt: x.arrivesAt })),
  bookings: t.bookings.map((b) => ({ id: b.id, category: b.category, status: b.status, referenceCode: b.referenceCode })),
});
