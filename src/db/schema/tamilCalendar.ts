import {
  pgTable,
  date,
  varchar,
  integer,
  boolean,
  jsonb,
  timestamp,
  serial,
  index,
} from "drizzle-orm/pg-core";

export interface NallaNeramSlot {
  morning: string;
  evening: string;
}

export const DEFAULT_CALENDAR_DEMAND_CONFIG = {
  allowedWeekdays: [0, 1, 3, 4, 5],
  excludedTamilMonths: ["Aadi", "Purattasi", "Margazhi"],
  auspiciousThithis: [
    "Dwitiya",
    "Tritiya",
    "Panchami",
    "Saptami",
    "Dashami",
    "Ekadashi",
    "Dwadashi",
    "Trayodashi",
  ],
  auspiciousNakshatrams: [
    "Rohini",
    "Mrigashirsha",
    "Magha",
    "Uttara Phalguni",
    "Hasta",
    "Swati",
    "Anuradha",
    "Moola",
    "Uttara Ashadha",
    "Uttara Bhadrapada",
    "Revati",
  ],
  peakTamilMonths: [
    "Thai",
    "Maasi",
    "Panguni",
    "Vaikasi",
    "Aani",
    "Aavani",
    "Karthigai",
  ],
  lowTamilMonths: ["Aadi", "Purattasi", "Margazhi"],
  valarpiraiMuhurthamWeight: 55,
  theipiraiMuhurthamWeight: 35,
  weekendWeight: 20,
  peakTamilMonthWeight: 15,
  lowTamilMonthPenalty: -25,
  festivalWeight: 10,
  peakThreshold: 75,
  highThreshold: 50,
  mediumThreshold: 25,
};

export const tamilCalendarDays = pgTable(
  "tamil_calendar_days",
  {
    gregorianDate: date("gregorian_date", { mode: "string" }).primaryKey(),
    tamilMonth: varchar("tamil_month", { length: 40 }).notNull(),
    tamilDay: integer("tamil_day").notNull(),
    tamilYear: varchar("tamil_year", { length: 60 }).notNull(),
    thithi: varchar("thithi", { length: 60 }).notNull(),
    paksham: varchar("paksham", { length: 20 }).notNull(), // 'valarpirai' | 'theipirai'
    nakshatram: varchar("nakshatram", { length: 60 }).notNull(),
    nallaNeram: jsonb("nalla_neram").$type<NallaNeramSlot>().notNull(),
    gowriNallaNeram: jsonb("gowri_nalla_neram").$type<NallaNeramSlot>().notNull(),
    rahuKalam: varchar("rahu_kalam", { length: 40 }).notNull(),
    yamagandam: varchar("yamagandam", { length: 40 }).notNull(),
    kuligai: varchar("kuligai", { length: 40 }).notNull(),
    isKariNaal: boolean("is_kari_naal").notNull().default(false),
    isMuhurtham: boolean("is_muhurtham").notNull().default(false),
    muhurthamType: varchar("muhurtham_type", { length: 20 }), // 'valarpirai' | 'theipirai' | null
    isManualOverride: boolean("is_manual_override").notNull().default(false),
    isFestival: boolean("is_festival").notNull().default(false),
    festivalNameEn: varchar("festival_name_en", { length: 160 }),
    festivalNameTa: varchar("festival_name_ta", { length: 160 }),
    demandScore: integer("demand_score").notNull().default(0),
    demandTier: varchar("demand_tier", { length: 20 }).notNull().default("NORMAL"), // 'PEAK' | 'HIGH' | 'MEDIUM' | 'NORMAL'
    demandReasons: jsonb("demand_reasons").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("tamil_calendar_days_month_idx").on(table.tamilMonth),
    index("tamil_calendar_days_tier_idx").on(table.demandTier),
    index("tamil_calendar_days_muhurtham_idx").on(table.isMuhurtham),
  ]
);

export const calendarDemandConfig = pgTable("calendar_demand_config", {
  id: serial("id").primaryKey(),
  allowedWeekdays: jsonb("allowed_weekdays")
    .$type<number[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.allowedWeekdays),
  excludedTamilMonths: jsonb("excluded_tamil_months")
    .$type<string[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.excludedTamilMonths),
  auspiciousThithis: jsonb("auspicious_thithis")
    .$type<string[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.auspiciousThithis),
  auspiciousNakshatrams: jsonb("auspicious_nakshatrams")
    .$type<string[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.auspiciousNakshatrams),
  peakTamilMonths: jsonb("peak_tamil_months")
    .$type<string[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.peakTamilMonths),
  lowTamilMonths: jsonb("low_tamil_months")
    .$type<string[]>()
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.lowTamilMonths),
  valarpiraiMuhurthamWeight: integer("valarpirai_muhurtham_weight")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.valarpiraiMuhurthamWeight),
  theipiraiMuhurthamWeight: integer("theipirai_muhurtham_weight")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.theipiraiMuhurthamWeight),
  weekendWeight: integer("weekend_weight")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.weekendWeight),
  peakTamilMonthWeight: integer("peak_tamil_month_weight")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.peakTamilMonthWeight),
  lowTamilMonthPenalty: integer("low_tamil_month_penalty")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.lowTamilMonthPenalty),
  festivalWeight: integer("festival_weight")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.festivalWeight),
  peakThreshold: integer("peak_threshold")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.peakThreshold),
  highThreshold: integer("high_threshold")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.highThreshold),
  mediumThreshold: integer("medium_threshold")
    .notNull()
    .default(DEFAULT_CALENDAR_DEMAND_CONFIG.mediumThreshold),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type TamilCalendarDayRow = typeof tamilCalendarDays.$inferSelect;
export type NewTamilCalendarDayRow = typeof tamilCalendarDays.$inferInsert;
export type CalendarDemandConfigRow = typeof calendarDemandConfig.$inferSelect;
