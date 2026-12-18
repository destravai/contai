// Gerado por packages/jobs/scripts/bundle.mjs: não edite. npm run bundle -w @contai/jobs

// ../shared/src/money.ts
function assertCents(value) {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Valor monet\xE1rio inv\xE1lido (esperado centavos inteiros): ${value}`);
  }
  return value;
}
function ratio(numerator, denominator) {
  if (denominator === 0) return null;
  return numerator / denominator;
}
var formatters = /* @__PURE__ */ new Map();
function formatter(opts) {
  const key = `${opts.signDisplay ?? "auto"}|${opts.withCents ?? true}`;
  let f = formatters.get(key);
  if (!f) {
    const digits = opts.withCents === false ? 0 : 2;
    f = new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      signDisplay: opts.signDisplay ?? "auto",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
    formatters.set(key, f);
  }
  return f;
}
function formatBRL(cents, opts = {}) {
  assertCents(cents);
  return formatter(opts).format(cents / 100);
}

// ../../node_modules/@date-fns/tz/tzName/index.js
function tzName(timeZone, date, format = "long") {
  return new Intl.DateTimeFormat("en-US", {
    // Enforces engine to render the time. Without the option JavaScriptCore omits it.
    hour: "numeric",
    timeZone,
    timeZoneName: format
  }).format(date).split(/\s/g).slice(2).join(" ");
}

// ../../node_modules/@date-fns/tz/tzOffset/index.js
var offsetFormatCache = {};
var offsetCache = {};
function tzOffset(timeZone, date) {
  try {
    const format = offsetFormatCache[timeZone] ||= new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset"
    }).format;
    const offsetStr = format(date).split("GMT")[1];
    if (offsetStr in offsetCache) return offsetCache[offsetStr];
    return calcOffset(offsetStr, offsetStr.split(":"));
  } catch {
    if (timeZone in offsetCache) return offsetCache[timeZone];
    const captures = timeZone?.match(offsetRe);
    if (captures) return calcOffset(timeZone, captures.slice(1));
    return NaN;
  }
}
var offsetRe = /([+-]\d\d):?(\d\d)?/;
function calcOffset(cacheStr, values) {
  const hours = +(values[0] || 0);
  const minutes = +(values[1] || 0);
  const seconds = +(values[2] || 0) / 60;
  return offsetCache[cacheStr] = hours * 60 + minutes > 0 ? hours * 60 + minutes + seconds : hours * 60 - minutes - seconds;
}

// ../../node_modules/@date-fns/tz/date/mini.js
var TZDateMini = class _TZDateMini extends Date {
  //#region static
  constructor(...args) {
    super();
    if (args.length > 1 && typeof args[args.length - 1] === "string") {
      this.timeZone = args.pop();
    }
    this.internal = /* @__PURE__ */ new Date();
    if (isNaN(tzOffset(this.timeZone, this))) {
      this.setTime(NaN);
    } else {
      if (!args.length) {
        this.setTime(Date.now());
      } else if (typeof args[0] === "number" && (args.length === 1 || args.length === 2 && typeof args[1] !== "number")) {
        this.setTime(args[0]);
      } else if (typeof args[0] === "string") {
        this.setTime(+new Date(args[0]));
      } else if (args[0] instanceof Date) {
        this.setTime(+args[0]);
      } else {
        this.setTime(+new Date(...args));
        adjustToSystemTZ(this, args);
      }
    }
  }
  static tz(tz, ...args) {
    return args.length ? new _TZDateMini(...args, tz) : new _TZDateMini(Date.now(), tz);
  }
  //#endregion
  //#region time zone
  withTimeZone(timeZone) {
    return new _TZDateMini(+this, timeZone);
  }
  getTimezoneOffset() {
    const offset = -tzOffset(this.timeZone, this);
    return offset > 0 ? Math.floor(offset) : Math.ceil(offset);
  }
  //#endregion
  //#region time
  setTime(_time) {
    Date.prototype.setTime.apply(this, arguments);
    syncToInternal(this);
    return +this;
  }
  //#endregion
  //#region date-fns integration
  [/* @__PURE__ */ Symbol.for("constructDateFrom")](date) {
    return new _TZDateMini(+new Date(date), this.timeZone);
  }
  //#endregion
};
var re = /^(get|set)(?!UTC)/;
Object.getOwnPropertyNames(Date.prototype).forEach((method) => {
  if (!re.test(method)) return;
  const utcMethod = method.replace(re, "$1UTC");
  if (!TZDateMini.prototype[utcMethod]) return;
  if (method.startsWith("get")) {
    TZDateMini.prototype[method] = function() {
      return this.internal[utcMethod]();
    };
  } else {
    TZDateMini.prototype[method] = function() {
      Date.prototype[utcMethod].apply(this.internal, arguments);
      syncFromInternal(this);
      return +this;
    };
    TZDateMini.prototype[utcMethod] = function() {
      Date.prototype[utcMethod].apply(this, arguments);
      syncToInternal(this);
      return +this;
    };
  }
});
function syncToInternal(date) {
  date.internal.setTime(+date);
  date.internal.setUTCSeconds(date.internal.getUTCSeconds() - // Round after converting minutes to seconds to avoid fractional offset
  // precision errors from historical offsets.
  Math.round(-tzOffset(date.timeZone, date) * 60));
}
function syncFromInternal(date) {
  Date.prototype.setFullYear.call(date, date.internal.getUTCFullYear(), date.internal.getUTCMonth(), date.internal.getUTCDate());
  Date.prototype.setHours.call(date, date.internal.getUTCHours(), date.internal.getUTCMinutes(), date.internal.getUTCSeconds(), date.internal.getUTCMilliseconds());
  adjustToSystemTZ(date);
}
function adjustToSystemTZ(date, constructorArgs) {
  const expectedInternalTime = Array.isArray(constructorArgs) ? constructorArgsToInternalTime(constructorArgs) : +date.internal;
  const offsetWithSeconds = tzOffset(date.timeZone, date);
  const offset = offsetWithSeconds > 0 ? Math.floor(offsetWithSeconds) : Math.ceil(offsetWithSeconds);
  const prevHour = /* @__PURE__ */ new Date(+date);
  prevHour.setUTCHours(prevHour.getUTCHours() - 1);
  const systemOffset = -(/* @__PURE__ */ new Date(+date)).getTimezoneOffset();
  const prevHourSystemOffset = -(/* @__PURE__ */ new Date(+prevHour)).getTimezoneOffset();
  const systemDSTChange = systemOffset - prevHourSystemOffset;
  let systemOffsetForDiff = systemOffset;
  if (systemDSTChange && systemOffset !== offset) {
    const systemHour = Date.prototype.getHours.apply(date);
    const expectedHour = Array.isArray(constructorArgs) ? constructorArgs[3] || 0 : date.internal.getUTCHours();
    if (systemHour !== expectedHour) {
      const testDate = /* @__PURE__ */ new Date(+date);
      const testOffsetDiff = systemOffset - offset;
      if (testOffsetDiff) testDate.setUTCMinutes(testDate.getUTCMinutes() + testOffsetDiff);
      const testOffsetWithSeconds = tzOffset(date.timeZone, testDate);
      const testOffset = testOffsetWithSeconds > 0 ? Math.floor(testOffsetWithSeconds) : Math.ceil(testOffsetWithSeconds);
      if (testOffset === offset) systemOffsetForDiff = prevHourSystemOffset;
    }
  }
  const offsetDiff = systemOffsetForDiff - offset;
  if (offsetDiff)
    Date.prototype.setUTCMinutes.call(date, Date.prototype.getUTCMinutes.call(date) + offsetDiff);
  const systemDate = /* @__PURE__ */ new Date(+date);
  systemDate.setUTCSeconds(0);
  const systemSecondsOffset = systemOffset > 0 ? systemDate.getSeconds() : (systemDate.getSeconds() - 60) % 60;
  const secondsOffset = Math.round(-(tzOffset(date.timeZone, date) * 60)) % 60;
  if (secondsOffset || systemSecondsOffset)
    Date.prototype.setUTCSeconds.call(date, Date.prototype.getUTCSeconds.call(date) + secondsOffset + systemSecondsOffset);
  const postOffsetWithSeconds = tzOffset(date.timeZone, date);
  const postOffset = postOffsetWithSeconds > 0 ? Math.floor(postOffsetWithSeconds) : Math.ceil(postOffsetWithSeconds);
  const postSystemOffset = -(/* @__PURE__ */ new Date(+date)).getTimezoneOffset();
  const postOffsetDiff = postSystemOffset - postOffset;
  const offsetChanged = postOffset !== offset;
  const postDiff = postOffsetDiff - offsetDiff;
  const targetDSTShift = postOffset - offset;
  const postOffsetCandidate = expectedInternalTime - postOffset * 60 * 1e3;
  const normalizedTargetDSTGap = targetDSTShift > 0 && targetInternalTime(date) - expectedInternalTime === targetDSTShift * 60 * 1e3 && targetInternalTime(date, postOffsetCandidate) !== expectedInternalTime;
  if (offsetChanged && postDiff && !normalizedTargetDSTGap) {
    Date.prototype.setUTCMinutes.call(date, Date.prototype.getUTCMinutes.call(date) + postDiff);
    const newOffsetWithSeconds = tzOffset(date.timeZone, date);
    const newOffset = newOffsetWithSeconds > 0 ? Math.floor(newOffsetWithSeconds) : Math.ceil(newOffsetWithSeconds);
    const offsetChange = postOffset - newOffset;
    if (offsetChange && postDiff < 0) {
      Date.prototype.setUTCMinutes.call(date, Date.prototype.getUTCMinutes.call(date) + offsetChange);
    }
  }
  syncToInternal(date);
  const expectedTime = constructorArgs ? expectedInternalTime : expectedInternalTime + secondsOffset * 1e3;
  const drift = expectedTime - +date.internal;
  if (drift && Math.abs(drift) < 30 * 60 * 1e3) {
    Date.prototype.setTime.call(date, +date + drift);
    syncToInternal(date);
  }
}
function constructorArgsToInternalTime(args) {
  return Date.UTC(args[0], args.length > 1 ? args[1] : 0, args.length > 2 ? args[2] : 1, ...args.slice(3));
}
function targetInternalTime(date, time) {
  const internal = new Date(time ?? +date);
  internal.setUTCSeconds(internal.getUTCSeconds() - Math.round(-tzOffset(date.timeZone, internal) * 60));
  return +internal;
}

// ../../node_modules/@date-fns/tz/date/index.js
var TZDate = class _TZDate extends TZDateMini {
  //#region static
  static tz(tz, ...args) {
    return args.length ? new _TZDate(...args, tz) : new _TZDate(Date.now(), tz);
  }
  //#endregion
  //#region representation
  toISOString() {
    const [sign, hours, minutes] = this.tzComponents();
    const tz = `${sign}${hours}:${minutes}`;
    return this.internal.toISOString().slice(0, -1) + tz;
  }
  toString() {
    return `${this.toDateString()} ${this.toTimeString()}`;
  }
  toDateString() {
    const [day, date, month, year] = this.internal.toUTCString().split(" ");
    return `${day?.slice(0, -1)} ${month} ${date} ${year}`;
  }
  toTimeString() {
    const time = this.internal.toUTCString().split(" ")[4];
    const [sign, hours, minutes] = this.tzComponents();
    return `${time} GMT${sign}${hours}${minutes} (${tzName(this.timeZone, this)})`;
  }
  toLocaleString(locales, options) {
    return Date.prototype.toLocaleString.call(this, locales, {
      ...options,
      timeZone: options?.timeZone || this.timeZone
    });
  }
  toLocaleDateString(locales, options) {
    return Date.prototype.toLocaleDateString.call(this, locales, {
      ...options,
      timeZone: options?.timeZone || this.timeZone
    });
  }
  toLocaleTimeString(locales, options) {
    return Date.prototype.toLocaleTimeString.call(this, locales, {
      ...options,
      timeZone: options?.timeZone || this.timeZone
    });
  }
  //#endregion
  //#region private
  tzComponents() {
    const offset = this.getTimezoneOffset();
    const sign = offset > 0 ? "-" : "+";
    const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
    const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
    return [sign, hours, minutes];
  }
  //#endregion
  withTimeZone(timeZone) {
    return new _TZDate(+this, timeZone);
  }
  //#region date-fns integration
  [/* @__PURE__ */ Symbol.for("constructDateFrom")](date) {
    return new _TZDate(+new Date(date), this.timeZone);
  }
  //#endregion
};

// ../shared/src/dates.ts
var APP_TIMEZONE = "America/Sao_Paulo";
var LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
var MONTH_RE = /^(\d{4})-(\d{2})$/;
function pad(n, size = 2) {
  return String(n).padStart(size, "0");
}
function parseMonth(month) {
  const m = MONTH_RE.exec(month);
  if (!m) throw new RangeError(`M\xEAs inv\xE1lido: ${month}`);
  const year = Number(m[1]);
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) throw new RangeError(`M\xEAs inv\xE1lido: ${month}`);
  return { year, month: mm };
}
function parseLocalDate(date) {
  const m = LOCAL_DATE_RE.exec(date);
  if (!m) throw new RangeError(`Data inv\xE1lida: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}
function localDateOf(instant) {
  const z = new TZDate(instant.getTime(), APP_TIMEZONE);
  return `${pad(z.getFullYear(), 4)}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}`;
}
function monthOf(date) {
  return date.slice(0, 7);
}
function dayOfMonth(date) {
  return parseLocalDate(date).day;
}
function today(now = /* @__PURE__ */ new Date()) {
  return localDateOf(now);
}
function daysInMonth(month) {
  const { year, month: mm } = parseMonth(month);
  return new Date(Date.UTC(year, mm, 0)).getUTCDate();
}
function addMonths(month, delta) {
  const { year, month: mm } = parseMonth(month);
  const index = year * 12 + (mm - 1) + delta;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return `${pad(y, 4)}-${pad(m)}`;
}
function timeContext(month, todayDate) {
  const total = daysInMonth(month);
  const current = monthOf(todayDate);
  if (current > month)
    return { phase: "past", daysInMonth: total, daysElapsed: total, daysRemaining: 0 };
  if (current < month)
    return { phase: "future", daysInMonth: total, daysElapsed: 0, daysRemaining: total };
  const day = dayOfMonth(todayDate);
  return { phase: "current", daysInMonth: total, daysElapsed: day, daysRemaining: total - day + 1 };
}
function formatDateBR(value) {
  const local = value instanceof Date ? localDateOf(value) : value;
  const { year, month, day } = parseLocalDate(local);
  return `${pad(day)}/${pad(month)}/${pad(year, 4)}`;
}

// ../finance-engine/src/month-summary.ts
var EARLY_MONTH_DAYS = 5;
var HISTORY_WINDOW_MONTHS = 3;
var BUDGET_WARNING_RATIO = 0.75;
var BUDGET_DANGER_RATIO = 0.9;
function budgetStatus(spent, limit) {
  if (limit <= 0) return spent > 0 ? "over" : "no_budget";
  const r = spent / limit;
  if (r > 1) return "over";
  if (r >= BUDGET_DANGER_RATIO) return "danger";
  if (r >= BUDGET_WARNING_RATIO) return "warning";
  return "ok";
}
function isCountable(t, month) {
  return t.confirmationStatus === "confirmed" && !t.deleted && t.amountCents !== null && monthOf(t.occurredOn) === month;
}
function sum(values) {
  let total = 0;
  for (const v of values) total += v;
  return total;
}
function computeMonthSummary(input) {
  const { month, today: today2 } = input;
  const time = timeContext(month, today2);
  for (const t of input.transactions) if (t.amountCents !== null) assertCents(t.amountCents);
  for (const p of input.planned) assertCents(p.amountCents);
  for (const b of input.budgets) assertCents(b.limitCents);
  const kindOf = new Map(input.categories.map((c) => [c.id, c.kind]));
  const countable = input.transactions.filter((t) => isCountable(t, month));
  const settledBy = /* @__PURE__ */ new Map();
  for (const t of countable) {
    if (t.plannedItemId)
      settledBy.set(t.plannedItemId, (settledBy.get(t.plannedItemId) ?? 0) + t.amountCents);
  }
  const activePlanned = input.planned.filter(
    (p) => p.status !== "skipped" && monthOf(p.dueDate) === month
  );
  const isSettled = (p) => settledBy.has(p.id) || p.status === "paid" || p.status === "received";
  const settledWithoutTx = (p) => isSettled(p) && !settledBy.has(p.id);
  const plannedIncome = activePlanned.filter((p) => p.kind === "income");
  const plannedFixed = activePlanned.filter((p) => p.kind === "fixed_expense");
  const incomeTx = countable.filter((t) => t.type === "income");
  const incomeRealized = sum(incomeTx.map((t) => t.amountCents)) + sum(plannedIncome.filter(settledWithoutTx).map((p) => p.amountCents));
  const incomePlanned = sum(plannedIncome.map((p) => p.amountCents));
  const incomePending = sum(plannedIncome.filter((p) => !isSettled(p)).map((p) => p.amountCents));
  const expenseTx = countable.filter((t) => t.type === "expense");
  const fixedIds = new Set(plannedFixed.map((p) => p.id));
  const fixedPlanned = sum(plannedFixed.map((p) => p.amountCents));
  const fixedPaidWithoutTx = sum(plannedFixed.filter(settledWithoutTx).map((p) => p.amountCents));
  const fixedPaid = sum(
    expenseTx.filter((t) => t.plannedItemId && fixedIds.has(t.plannedItemId)).map((t) => t.amountCents)
  ) + fixedPaidWithoutTx;
  const fixedPending = sum(plannedFixed.filter((p) => !isSettled(p)).map((p) => p.amountCents));
  const expensesRealized = sum(expenseTx.map((t) => t.amountCents)) + fixedPaidWithoutTx;
  const uncategorized = sum(
    expenseTx.filter((t) => t.categoryId === null).map((t) => t.amountCents)
  );
  const variableIds = /* @__PURE__ */ new Set();
  for (const c of input.categories) if (c.kind === "variable") variableIds.add(c.id);
  const limits = /* @__PURE__ */ new Map();
  for (const b of input.budgets) {
    if (kindOf.get(b.categoryId) === "variable") {
      limits.set(b.categoryId, (limits.get(b.categoryId) ?? 0) + b.limitCents);
    }
  }
  const spentBy = /* @__PURE__ */ new Map();
  for (const t of expenseTx) {
    if (t.categoryId && variableIds.has(t.categoryId)) {
      spentBy.set(t.categoryId, (spentBy.get(t.categoryId) ?? 0) + t.amountCents);
    }
  }
  const historyWindow = new Set(
    Array.from({ length: HISTORY_WINDOW_MONTHS }, (_, i) => addMonths(month, -(i + 1)))
  );
  const historyBy = /* @__PURE__ */ new Map();
  for (const h of input.history ?? []) {
    if (!historyWindow.has(h.month)) continue;
    const list = historyBy.get(h.categoryId) ?? [];
    list.push(assertCents(h.spentCents));
    historyBy.set(h.categoryId, list);
  }
  const early = time.phase === "future" || time.phase === "current" && time.daysElapsed <= EARLY_MONTH_DAYS;
  let usedHistory = false;
  const categories = [...variableIds].map((categoryId) => {
    const limitCents = limits.get(categoryId) ?? 0;
    const spentCents = spentBy.get(categoryId) ?? 0;
    let projectedCents;
    if (time.phase === "past") {
      projectedCents = spentCents;
    } else if (early) {
      const hist = historyBy.get(categoryId);
      if (hist && hist.length > 0) {
        usedHistory = true;
        projectedCents = Math.max(spentCents, Math.round(sum(hist) / hist.length));
      } else {
        projectedCents = Math.max(spentCents, limitCents);
      }
    } else {
      projectedCents = Math.round(spentCents / time.daysElapsed * time.daysInMonth);
    }
    return {
      categoryId,
      limitCents,
      spentCents,
      remainingCents: limitCents - spentCents,
      consumedRatio: limitCents > 0 ? spentCents / limitCents : null,
      status: budgetStatus(spentCents, limitCents),
      expectedByNowCents: Math.round(limitCents * time.daysElapsed / time.daysInMonth),
      projectedCents
    };
  });
  const variableBudget = sum(categories.map((c) => c.limitCents));
  const variableSpent = sum(categories.map((c) => c.spentCents));
  const variableRemainingPositive = sum(categories.map((c) => Math.max(0, c.remainingCents)));
  const variableProjected = sum(categories.map((c) => c.projectedCents));
  const cash = incomeRealized - expensesRealized;
  const committed = fixedPending + variableRemainingPositive;
  const method = time.phase === "past" ? "closed" : early ? usedHistory ? "history" : "budget" : "pace";
  const projectedIncome = incomeRealized + incomePending;
  const projectedExpenses = expensesRealized - variableSpent + variableProjected + fixedPending;
  return {
    month,
    time,
    income: {
      plannedCents: incomePlanned,
      realizedCents: incomeRealized,
      pendingCents: incomePending,
      committedByFixedRatio: ratio(fixedPlanned, incomePlanned)
    },
    fixed: { plannedCents: fixedPlanned, paidCents: fixedPaid, pendingCents: fixedPending },
    variable: {
      budgetCents: variableBudget,
      spentCents: variableSpent,
      remainingPositiveCents: variableRemainingPositive,
      consumedRatio: ratio(variableSpent, variableBudget)
    },
    expenses: { realizedCents: expensesRealized, uncategorizedCents: uncategorized },
    balances: {
      plannedCents: incomePlanned - fixedPlanned - variableBudget,
      cashCents: cash,
      committedCents: committed,
      availableCents: cash - committed
    },
    dailyLimitCents: time.daysRemaining > 0 ? Math.floor(variableRemainingPositive / time.daysRemaining) : 0,
    projection: {
      method,
      incomeCents: projectedIncome,
      variableCents: variableProjected,
      expensesCents: projectedExpenses,
      closingBalanceCents: projectedIncome - projectedExpenses
    },
    categories
  };
}

// ../finance-engine/src/dashboard.ts
function settlementDate(p, today2) {
  return monthOf(today2) === monthOf(p.dueDate) && today2 < p.dueDate ? today2 : p.dueDate;
}
function realizedEvents(input) {
  const countable = input.transactions.filter((t) => isCountable(t, input.month));
  const settledByTx = new Set(countable.map((t) => t.plannedItemId).filter(Boolean));
  const events = [];
  for (const t of countable) {
    if (t.type === "transfer") continue;
    events.push({
      date: t.occurredOn,
      type: t.type,
      amountCents: t.amountCents,
      categoryId: t.categoryId
    });
  }
  for (const p of input.planned) {
    if (monthOf(p.dueDate) !== input.month || p.status === "skipped") continue;
    if (settledByTx.has(p.id)) continue;
    if (p.status !== "paid" && p.status !== "received") continue;
    events.push({
      date: settlementDate(p, input.today),
      type: p.kind === "income" ? "income" : "expense",
      amountCents: p.amountCents,
      categoryId: p.categoryId ?? null
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
function spendingByCategory(input) {
  const kindOf = new Map(input.categories.map((c) => [c.id, c.kind]));
  const by = /* @__PURE__ */ new Map();
  let total = 0;
  for (const e of realizedEvents(input)) {
    if (e.type !== "expense") continue;
    by.set(e.categoryId, (by.get(e.categoryId) ?? 0) + e.amountCents);
    total += e.amountCents;
  }
  return [...by.entries()].filter(([, v]) => v > 0).map(([categoryId, spentCents]) => ({
    categoryId,
    kind: categoryId ? kindOf.get(categoryId) ?? null : null,
    spentCents,
    share: total > 0 ? spentCents / total : 0
  })).sort((a, b) => b.spentCents - a.spentCents);
}
function historyFrom(inputs) {
  const out = [];
  for (const input of inputs) {
    for (const c of spendingByCategory(input)) {
      if (c.categoryId && c.kind === "variable") {
        out.push({ categoryId: c.categoryId, month: input.month, spentCents: c.spentCents });
      }
    }
  }
  return out;
}

// ../finance-engine/src/alerts.ts
var DEFAULT_ALERT_SETTINGS = {
  budgetThresholds: [50, 75, 90, 100],
  paceMarginPp: 15,
  paceFromDay: 5,
  dueSoonDays: 3,
  incomeLateDays: 2,
  outlierFactor: 3,
  outlierMinSamples: 5,
  increaseFactor: 1.2,
  increaseMinCents: 5e3,
  minBudgetCents: 5e3,
  reviewAfterHours: 24,
  disabledKinds: []
};
var SEVERITY_WEIGHT = { critical: 3, warning: 2, info: 1 };
function settingsWithDefaults(s = {}) {
  const merged = { ...DEFAULT_ALERT_SETTINGS, ...s };
  return { ...merged, budgetThresholds: [...merged.budgetThresholds].sort((a, b) => a - b) };
}
function addDays(date, n) {
  const d = /* @__PURE__ */ new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
}
function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
function budgetSeverity(threshold) {
  if (threshold >= 100) return "critical";
  if (threshold >= 75) return "warning";
  return "info";
}
function settledIds(input) {
  const ids = /* @__PURE__ */ new Set();
  for (const t of input.transactions) {
    if (t.plannedItemId && isCountable(t, input.month)) ids.add(t.plannedItemId);
  }
  return ids;
}
function spentByCategoryUntil(input, lastDay) {
  const out = /* @__PURE__ */ new Map();
  for (const e of realizedEvents(input)) {
    if (e.type !== "expense" || !e.categoryId) continue;
    if (dayOfMonth(e.date) > lastDay) continue;
    out.set(e.categoryId, (out.get(e.categoryId) ?? 0) + e.amountCents);
  }
  return out;
}
function evaluateAlerts(input, summary) {
  const cfg = settingsWithDefaults(input.settings);
  const cur = input.current;
  const s = summary ?? computeMonthSummary(cur);
  const month = cur.month;
  const today2 = cur.today;
  const current = s.time.phase === "current";
  const alerts = [];
  const push = (a) => alerts.push({ ...a, month });
  const kindOf = new Map(cur.categories.map((c) => [c.id, c.kind]));
  for (const c of s.categories) {
    if (c.limitCents < cfg.minBudgetCents || c.consumedRatio === null) continue;
    const pct = c.consumedRatio * 100;
    const crossed = cfg.budgetThresholds.filter((t) => pct >= t);
    const threshold = crossed.at(-1);
    if (threshold !== void 0) {
      push({
        kind: "budget_threshold",
        dedupeKey: `budget:${threshold}:${c.categoryId}:${month}`,
        severity: budgetSeverity(threshold),
        impactCents: c.spentCents,
        payload: {
          categoryId: c.categoryId,
          threshold,
          spentCents: c.spentCents,
          limitCents: c.limitCents
        }
      });
    }
    if (current && s.time.daysElapsed >= cfg.paceFromDay && c.status !== "over" && pct > s.time.daysElapsed / s.time.daysInMonth * 100 + cfg.paceMarginPp) {
      push({
        kind: "pace",
        dedupeKey: `pace:${c.categoryId}:${month}`,
        severity: "warning",
        impactCents: c.spentCents - c.expectedByNowCents,
        payload: {
          categoryId: c.categoryId,
          consumedPct: Math.round(pct),
          elapsedPct: Math.round(s.time.daysElapsed / s.time.daysInMonth * 100),
          spentCents: c.spentCents,
          limitCents: c.limitCents
        }
      });
    }
  }
  if (current && s.projection.closingBalanceCents < 0) {
    push({
      kind: "closing_negative",
      dedupeKey: `closing-negative:${month}`,
      severity: "critical",
      impactCents: -s.projection.closingBalanceCents,
      payload: { closingCents: s.projection.closingBalanceCents, method: s.projection.method }
    });
  }
  const settled = settledIds(cur);
  const pendingPlanned = cur.planned.filter(
    (p) => p.status === "pending" && !settled.has(p.id) && monthOf(p.dueDate) === month
  );
  if (current) {
    for (const p of pendingPlanned) {
      if (p.kind === "fixed_expense") {
        if (p.dueDate < today2) {
          push({
            kind: "bill_overdue",
            dedupeKey: `overdue:${p.id}`,
            severity: "critical",
            impactCents: p.amountCents,
            payload: { plannedItemId: p.id, dueDate: p.dueDate, amountCents: p.amountCents }
          });
        } else if (p.dueDate <= addDays(today2, cfg.dueSoonDays)) {
          push({
            kind: "bill_due",
            dedupeKey: `due:${p.id}`,
            severity: "warning",
            impactCents: p.amountCents,
            payload: {
              plannedItemId: p.id,
              dueDate: p.dueDate,
              amountCents: p.amountCents,
              inDays: daysBetween(today2, p.dueDate)
            }
          });
        }
      } else if (p.dueDate <= addDays(today2, -cfg.incomeLateDays)) {
        push({
          kind: "income_late",
          dedupeKey: `income-late:${p.id}`,
          severity: "warning",
          impactCents: p.amountCents,
          payload: { plannedItemId: p.id, dueDate: p.dueDate, amountCents: p.amountCents }
        });
      }
    }
  }
  const monthExpenses = cur.transactions.filter(
    (t) => isCountable(t, month) && t.type === "expense" && t.categoryId !== null
  );
  const pastByCategory = /* @__PURE__ */ new Map();
  for (const t of input.pastTransactions ?? []) {
    if (t.type !== "expense" || !t.categoryId || t.amountCents === null) continue;
    if (t.deleted || t.confirmationStatus !== "confirmed" || monthOf(t.occurredOn) >= month) {
      continue;
    }
    const list = pastByCategory.get(t.categoryId) ?? [];
    list.push(t.amountCents);
    pastByCategory.set(t.categoryId, list);
  }
  for (const t of monthExpenses) {
    if (t.plannedItemId) continue;
    const samples = [
      ...pastByCategory.get(t.categoryId) ?? [],
      ...monthExpenses.filter((o) => o.id !== t.id && o.categoryId === t.categoryId && !o.plannedItemId).map((o) => o.amountCents)
    ];
    if (samples.length < cfg.outlierMinSamples) continue;
    const m = median(samples);
    if (m > 0 && t.amountCents > cfg.outlierFactor * m) {
      push({
        kind: "outlier",
        dedupeKey: `outlier:${t.id}`,
        severity: "warning",
        impactCents: Math.round(t.amountCents - m),
        payload: {
          transactionId: t.id,
          categoryId: t.categoryId,
          amountCents: t.amountCents,
          medianCents: Math.round(m)
        }
      });
    }
  }
  if (current && input.previous) {
    const day = dayOfMonth(today2);
    const prevDays = daysInMonth(input.previous.month);
    const now = spentByCategoryUntil(cur, day);
    const before = spentByCategoryUntil(input.previous, Math.min(day, prevDays));
    for (const [categoryId, spent] of now) {
      if (kindOf.get(categoryId) !== "variable") continue;
      const prev = before.get(categoryId) ?? 0;
      if (prev <= 0) continue;
      if (spent > cfg.increaseFactor * prev && spent - prev >= cfg.increaseMinCents) {
        push({
          kind: "category_increase",
          dedupeKey: `increase:${categoryId}:${month}`,
          severity: "info",
          impactCents: spent - prev,
          payload: { categoryId, spentCents: spent, previousCents: prev, day }
        });
      }
    }
  }
  if (current && s.income.realizedCents > 0) {
    const nextIncome = pendingPlanned.filter((p) => p.kind === "income" && p.dueDate >= today2).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const horizon = nextIncome?.dueDate ?? `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
    const billsUntil = pendingPlanned.filter((p) => p.kind === "fixed_expense" && p.dueDate <= horizon).reduce((acc, p) => acc + p.amountCents, 0);
    const pace = s.time.daysElapsed > 0 ? s.variable.spentCents / s.time.daysElapsed : 0;
    const projected = s.balances.cashCents - billsUntil - Math.round(pace * daysBetween(today2, horizon));
    if (projected < 0) {
      push({
        kind: "cash_risk",
        dedupeKey: `cash-risk:${month}:${nextIncome?.id ?? "fim"}`,
        severity: "critical",
        impactCents: -projected,
        payload: {
          beforeDate: horizon,
          plannedItemId: nextIncome?.id ?? null,
          projectedCents: projected
        }
      });
    }
  }
  const review = input.review;
  if (review && review.pendingCount > 0 && review.oldestPendingAt) {
    const ageHours = (Date.parse(input.now) - Date.parse(review.oldestPendingAt)) / 36e5;
    if (ageHours >= cfg.reviewAfterHours) {
      push({
        kind: "review_pending",
        dedupeKey: `review:${today2}`,
        severity: "info",
        impactCents: 0,
        payload: { count: review.pendingCount }
      });
    }
  }
  for (const d of review?.duplicates ?? []) {
    push({
      kind: "possible_duplicate",
      dedupeKey: `duplicate:${d.id}`,
      severity: "info",
      impactCents: d.amountCents ?? 0,
      payload: { transactionId: d.id, amountCents: d.amountCents }
    });
  }
  const disabled = new Set(cfg.disabledKinds);
  return rankAlerts(alerts.filter((a) => !disabled.has(a.kind)));
}
function rankAlerts(list) {
  return [...list].sort(
    (a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || b.impactCents - a.impactCents
  );
}
var num = (p, k) => Number(p[k] ?? 0);
var str = (p, k) => String(p[k] ?? "");
function whenDue(inDays, date) {
  if (inDays === 0) return "vence hoje";
  if (inDays === 1) return "vence amanh\xE3";
  return `vence em ${formatDateBR(date)}`;
}
function alertText(a, labels) {
  const p = a.payload;
  const cat = () => labels.category(str(p, "categoryId"));
  switch (a.kind) {
    case "budget_threshold": {
      const t = num(p, "threshold");
      const spent = num(p, "spentCents");
      const limit = num(p, "limitCents");
      return t >= 100 ? {
        title: `${cat()} passou do or\xE7amento`,
        body: `${formatBRL(spent)} de ${formatBRL(limit)}: ${formatBRL(spent - limit)} acima.`
      } : {
        title: `${cat()} chegou a ${t}% do or\xE7amento`,
        body: `${formatBRL(spent)} de ${formatBRL(limit)}. Restam ${formatBRL(limit - spent)} para o m\xEAs.`
      };
    }
    case "pace":
      return {
        title: `${cat()} est\xE1 acima do ritmo`,
        body: `J\xE1 foi ${num(p, "consumedPct")}% do or\xE7amento com ${num(p, "elapsedPct")}% do m\xEAs decorrido.`
      };
    case "closing_negative":
      return {
        title: "Proje\xE7\xE3o de fechamento negativa",
        body: `No ritmo atual, o m\xEAs fecha em ${formatBRL(num(p, "closingCents"))}.`
      };
    case "bill_due":
      return {
        title: `${labels.planned(str(p, "plannedItemId"))} ${whenDue(num(p, "inDays"), str(p, "dueDate"))}`,
        body: `${formatBRL(num(p, "amountCents"))}. Marque como paga quando pagar.`
      };
    case "bill_overdue":
      return {
        title: `${labels.planned(str(p, "plannedItemId"))} est\xE1 vencida`,
        body: `Venceu em ${formatDateBR(str(p, "dueDate"))}: ${formatBRL(num(p, "amountCents"))}. Se j\xE1 pagou, marque como paga.`
      };
    case "income_late":
      return {
        title: `${labels.planned(str(p, "plannedItemId"))} ainda n\xE3o foi recebida`,
        body: `Era prevista para ${formatDateBR(str(p, "dueDate"))} (${formatBRL(num(p, "amountCents"))}). Se j\xE1 recebeu, marque como recebida.`
      };
    case "outlier":
      return {
        title: `Gasto fora do padr\xE3o em ${cat()}`,
        body: `${formatBRL(num(p, "amountCents"))} em ${labels.transaction(str(p, "transactionId"))}; o habitual \xE9 ${formatBRL(num(p, "medianCents"))}.`
      };
    case "category_increase":
      return {
        title: `${cat()} subiu em rela\xE7\xE3o ao m\xEAs passado`,
        body: `${formatBRL(num(p, "spentCents"))} at\xE9 o dia ${num(p, "day")}, contra ${formatBRL(num(p, "previousCents"))} no mesmo per\xEDodo do m\xEAs passado.`
      };
    case "cash_risk": {
      const income = p.plannedItemId ? labels.planned(str(p, "plannedItemId")) : null;
      return {
        title: `Risco de caixa antes de ${formatDateBR(str(p, "beforeDate"))}`,
        body: `Com as contas a pagar e o ritmo de gastos, o caixa do m\xEAs pode chegar a ${formatBRL(num(p, "projectedCents"))}${income ? ` antes de entrar ${income}` : " at\xE9 o fim do m\xEAs"}.`
      };
    }
    case "review_pending": {
      const n = num(p, "count");
      return {
        title: n === 1 ? "1 lan\xE7amento aguarda revis\xE3o" : `${n} lan\xE7amentos aguardam revis\xE3o`,
        body: "Confirme as categorias para manter os n\xFAmeros do m\xEAs certos."
      };
    }
    case "possible_duplicate":
      return {
        title: "Poss\xEDvel lan\xE7amento repetido",
        body: `${p.amountCents === null ? "Um lan\xE7amento" : formatBRL(num(p, "amountCents"))} em ${labels.transaction(str(p, "transactionId"))} parece j\xE1 ter sido registrado.`
      };
  }
}
function discreetText(count) {
  return {
    title: "ContAI",
    body: count === 1 ? "Voc\xEA tem um novo alerta financeiro." : `Voc\xEA tem ${count} novos alertas financeiros.`
  };
}

// ../finance-engine/src/closing.ts
var PROPOSAL_WEIGHTS = [3, 2, 1];
var PROPOSAL_STEP_CENTS = 1e3;
var RECURRENCE_MIN_MONTHS = 3;
var RECURRENCE_TOLERANCE = 0.1;
var roundUp = (v) => Math.ceil(v / PROPOSAL_STEP_CENTS) * PROPOSAL_STEP_CENTS;
var roundDown = (v) => Math.floor(v / PROPOSAL_STEP_CENTS) * PROPOSAL_STEP_CENTS;
function hasData(input) {
  return input.transactions.some((t) => isCountable(t, input.month));
}
function detectRecurrences(months) {
  const byMerchant = /* @__PURE__ */ new Map();
  for (const input of months) {
    for (const t of input.transactions) {
      if (t.type !== "expense" || !t.merchant || !isCountable(t, input.month)) continue;
      const perMonth = byMerchant.get(t.merchant) ?? /* @__PURE__ */ new Map();
      perMonth.set(input.month, (perMonth.get(input.month) ?? 0) + t.amountCents);
      byMerchant.set(t.merchant, perMonth);
    }
  }
  const out = [];
  for (const [merchant, perMonth] of byMerchant) {
    if (perMonth.size < RECURRENCE_MIN_MONTHS) continue;
    const values = [...perMonth.values()].sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const med = values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
    const steady = values.every((v) => Math.abs(v - med) <= med * RECURRENCE_TOLERANCE);
    if (!steady) continue;
    out.push({
      merchant,
      months: [...perMonth.keys()].sort(),
      averageCents: Math.round(values.reduce((a, v) => a + v, 0) / values.length)
    });
  }
  return out.sort((a, b) => b.averageCents - a.averageCents);
}
function proposeBudgets(months, summary, next) {
  const recent = months.slice(-PROPOSAL_WEIGHTS.length).reverse();
  const variable = new Set(
    months.at(-1).categories.filter((c) => c.kind === "variable").map((c) => c.id)
  );
  const spentBy = recent.map(
    (m) => new Map(spendingByCategory(m).map((c) => [c.categoryId ?? "", c.spentCents]))
  );
  const currentLimit = new Map(summary.categories.map((c) => [c.categoryId, c.limitCents]));
  const lines = [];
  for (const categoryId of variable) {
    let weighted = 0;
    let weights = 0;
    recent.forEach((m, i) => {
      if (!hasData(m)) return;
      weighted += (spentBy[i].get(categoryId) ?? 0) * PROPOSAL_WEIGHTS[i];
      weights += PROPOSAL_WEIGHTS[i];
    });
    const limit = currentLimit.get(categoryId) ?? 0;
    const basis = weights > 0 ? Math.round(weighted / weights) : limit;
    if (basis <= 0 && limit <= 0) continue;
    lines.push({
      categoryId,
      basisCents: basis,
      proposedCents: roundUp(basis),
      currentLimitCents: limit
    });
  }
  const room = next.plannedIncomeCents - next.plannedFixedCents;
  let total = lines.reduce((a, l) => a + l.proposedCents, 0);
  let scaled = false;
  if (total > room) {
    scaled = true;
    const factor = room > 0 ? room / total : 0;
    for (const l of lines) l.proposedCents = roundDown(l.proposedCents * factor);
    total = lines.reduce((a, l) => a + l.proposedCents, 0);
  }
  lines.sort((a, b) => b.proposedCents - a.proposedCents);
  return {
    month: next.month,
    lines,
    totalCents: total,
    plannedIncomeCents: next.plannedIncomeCents,
    plannedFixedCents: next.plannedFixedCents,
    plannedBalanceCents: room - total,
    scaled
  };
}
function buildClosing(input) {
  const target = input.months.at(-1);
  if (!target) throw new Error("Fechamento sem m\xEAs");
  const summary = computeMonthSummary(target);
  const prevInput = input.months.find((m) => m.month === addMonths(target.month, -1));
  const prev = prevInput ? computeMonthSummary(prevInput) : null;
  const diffs = summary.categories.filter((c) => c.limitCents > 0).map((c) => ({
    categoryId: c.categoryId,
    limitCents: c.limitCents,
    spentCents: c.spentCents,
    diffCents: c.spentCents - c.limitCents
  }));
  return {
    month: target.month,
    summary,
    previous: prev && prevInput && hasData(prevInput) ? {
      month: prev.month,
      incomeCents: prev.income.realizedCents,
      expensesCents: prev.expenses.realizedCents,
      resultCents: prev.income.realizedCents - prev.expenses.realizedCents
    } : null,
    result: {
      incomeCents: summary.income.realizedCents,
      expensesCents: summary.expenses.realizedCents,
      resultCents: summary.income.realizedCents - summary.expenses.realizedCents
    },
    overBudget: diffs.filter((d) => d.diffCents > 0).sort((a, b) => b.diffCents - a.diffCents),
    underBudget: diffs.filter((d) => d.diffCents < 0).sort((a, b) => a.diffCents - b.diffCents),
    recurrences: detectRecurrences(input.months),
    proposal: proposeBudgets(input.months, summary, input.next)
  };
}

// src/assemble.ts
var monthStart = (month) => `${month}-01`;
function toEngineInput(month, todayDate, categories, data, incomes = [], fixed = []) {
  const fixedById = new Map(fixed.map((f) => [f.id, f]));
  const incomeById = new Map(incomes.map((i) => [i.id, i]));
  return {
    month,
    today: todayDate,
    categories: categories.map((c) => ({ id: c.id, kind: c.kind })),
    planned: data.planned.map((p) => {
      const f = p.fixed_expense_id ? fixedById.get(p.fixed_expense_id) : void 0;
      const i = p.income_source_id ? incomeById.get(p.income_source_id) : void 0;
      return {
        id: p.id,
        kind: p.source_type,
        amountCents: p.amount_cents,
        dueDate: p.due_date,
        status: p.status,
        categoryId: (p.fixed_expense_id ? f?.category_id : i?.category_id) ?? null,
        personId: (p.fixed_expense_id ? f?.person_id : i?.person_id) ?? null,
        paymentMethod: p.fixed_expense_id ? f?.payment_method ?? null : null
      };
    }),
    budgets: data.budgets.map((b) => ({ categoryId: b.category_id, limitCents: b.limit_cents })),
    transactions: data.transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amountCents: t.amount_cents,
      categoryId: t.category_id,
      occurredOn: t.occurred_on,
      confirmationStatus: t.confirmation_status,
      deleted: t.deleted_at !== null,
      plannedItemId: t.planned_item_id,
      paymentMethod: t.payment_method ?? null,
      personId: t.person_id ?? null,
      institutionId: t.institution_id ?? null,
      ...t.source ? { source: t.source } : {},
      merchant: t.merchant_normalized ?? null
    }))
  };
}
function rowsOfMonth(rows, month) {
  const start = monthStart(month);
  return {
    planned: rows.planned.filter((p) => p.competence_month === start),
    budgets: rows.budgets.filter((b) => b.competence_month === start),
    transactions: rows.transactions.filter((t) => t.occurred_on.startsWith(month))
  };
}
function monthInputs(data, months, todayDate) {
  const plain = months.map(
    (m) => toEngineInput(
      m,
      todayDate,
      data.categories,
      rowsOfMonth(data.rows, m),
      data.incomes,
      data.fixed
    )
  );
  return plain.map((input, i) => ({
    ...input,
    history: historyFrom(plain.slice(Math.max(0, i - HISTORY_WINDOW_MONTHS), i))
  }));
}
function monthsBetween(from, to) {
  const out = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
function settingsFromRow(row) {
  if (!row) return {};
  return {
    budgetThresholds: row.budget_thresholds,
    paceMarginPp: row.pace_margin_pp,
    dueSoonDays: row.due_soon_days,
    incomeLateDays: row.income_late_days,
    disabledKinds: row.disabled_kinds
  };
}
function reviewFromRows(rows) {
  const oldest = rows.reduce(
    (min, r) => min === null || r.created_at < min ? r.created_at : min,
    null
  );
  return {
    pendingCount: rows.length,
    oldestPendingAt: oldest,
    duplicates: rows.filter((r) => r.possible_duplicate_of !== null).map((r) => ({ id: r.id, amountCents: r.amount_cents }))
  };
}
function labelsFrom(categories, incomes, fixed, planned, transactions) {
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const src = new Map([
    ...incomes.map((i) => [i.id, i.name]),
    ...fixed.map((f) => [f.id, f.name])
  ]);
  const plannedName = new Map(
    planned.map((p) => [p.id, src.get(p.income_source_id ?? p.fixed_expense_id ?? "")])
  );
  const merchant = new Map(transactions.map((t) => [t.id, t.merchant_normalized]));
  return {
    category: (id) => cat.get(id) ?? "Categoria",
    planned: (id) => plannedName.get(id) ?? "Conta prevista",
    transaction: (id) => merchant.get(id) || "lan\xE7amento sem estabelecimento"
  };
}
var LOOKBACK_MONTHS = 6;
function alertInputFor(data, current, todayDate, now) {
  const months = monthsBetween(addMonths(current, -LOOKBACK_MONTHS), current);
  const inputs = monthInputs(data, months, todayDate);
  const cur = inputs.at(-1);
  const previous = inputs.at(-2);
  return {
    current: cur,
    ...previous ? { previous } : {},
    pastTransactions: inputs.slice(0, -1).flatMap((i) => i.transactions),
    review: reviewFromRows(data.pendingReview),
    now: now.toISOString(),
    settings: settingsFromRow(data.settings)
  };
}
function hasMonthData(rows) {
  return rows.planned.length > 0 || rows.transactions.some((t) => t.deleted_at === null && t.confirmation_status === "confirmed");
}
function closingInputFor(data, month, todayDate) {
  const months = monthsBetween(addMonths(month, -(LOOKBACK_MONTHS - 1)), month);
  const next = addMonths(month, 1);
  const nextPlanned = rowsOfMonth(data.rows, next).planned;
  const sum2 = (kind) => nextPlanned.filter((p) => p.source_type === kind && p.status !== "skipped").reduce((s, p) => s + p.amount_cents, 0);
  return {
    months: monthInputs(data, months, todayDate),
    next: {
      month: next,
      plannedIncomeCents: sum2("income"),
      plannedFixedCents: sum2("fixed_expense")
    }
  };
}
function closingFor(data, month, todayDate) {
  return buildClosing(closingInputFor(data, month, todayDate));
}
function alertRow(householdId, a) {
  return {
    household_id: householdId,
    kind: a.kind,
    dedupe_key: a.dedupeKey,
    severity: a.severity,
    competence_month: monthStart(a.month),
    impact_cents: Math.max(0, Math.round(a.impactCents)),
    payload: a.payload
  };
}
function closingRow(householdId, c, source) {
  const { proposal, ...snapshot } = c;
  return {
    household_id: householdId,
    competence_month: monthStart(c.month),
    snapshot,
    proposal,
    source
  };
}

// src/daily-check.ts
var PUSH_SEVERITIES = ["warning", "critical"];
var MAX_PUSH_FAILURES = 5;
function pushMessage(alerts, showDetails, labels) {
  const base = { url: "/alertas", tag: "contai-alertas" };
  if (!showDetails || alerts.length === 0) return { ...discreetText(alerts.length), ...base };
  const top = rankAlerts(alerts.map((a) => ({ ...a, impactCents: a.impact_cents })))[0];
  const text = alertText(top, labels);
  return alerts.length === 1 ? { ...text, ...base } : { title: text.title, body: `${text.body} (+${alerts.length - 1} alertas)`, ...base };
}
async function checkHousehold(store, householdId, now, push) {
  const todayDate = today(now);
  const current = monthOf(todayDate);
  const previous = addMonths(current, -1);
  const report = { householdId, newAlerts: 0, pushed: 0, closed: null };
  await store.ensureMonth(householdId, current);
  const data = await store.loadHousehold(
    householdId,
    addMonths(current, -LOOKBACK_MONTHS),
    current
  );
  const alerts = evaluateAlerts(alertInputFor(data, current, todayDate, now));
  const fresh = alerts.length ? await store.insertAlerts(alerts.map((a) => alertRow(householdId, a))) : [];
  report.newAlerts = fresh.length;
  const toPush = fresh.filter((a) => PUSH_SEVERITIES.includes(a.severity));
  if (push && toPush.length) {
    const subs = await store.listSubscriptions(householdId);
    const labels = labelsFrom(
      data.categories,
      data.incomes,
      data.fixed,
      data.rows.planned,
      data.rows.transactions
    );
    let delivered = false;
    for (const sub of subs) {
      const result = await push(sub, pushMessage(toPush, sub.show_details, labels));
      await store.recordDelivery(sub, result);
      if (result === "ok") {
        delivered = true;
        report.pushed++;
      }
    }
    if (delivered) await store.markNotified(toPush.map((a) => a.id));
  }
  if (hasMonthData(rowsOfMonth(data.rows, previous)) && !await store.closingExists(householdId, previous)) {
    await store.insertClosing(
      closingRow(householdId, closingFor(data, previous, todayDate), "job")
    );
    report.closed = previous;
  }
  return report;
}
async function runDailyCheck(opts) {
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const households = await opts.store.listHouseholds();
  const out = [];
  for (const h of households) {
    try {
      out.push(await checkHousehold(opts.store, h, now, opts.push));
    } catch (e) {
      out.push({
        householdId: h,
        newAlerts: 0,
        pushed: 0,
        closed: null,
        error: e instanceof Error ? e.message : String(e)
      });
    }
  }
  return { ranAt: now.toISOString(), households: out };
}

// src/supabase-store.ts
var TX_JOB_COLUMNS = "id, type, amount_cents, category_id, occurred_on, confirmation_status, deleted_at, planned_item_id, payment_method, person_id, institution_id, source, merchant_normalized";
var PLANNED_COLUMNS = "id, source_type, income_source_id, fixed_expense_id, competence_month, due_date, amount_cents, status";
async function must(p) {
  const { data, error } = await p;
  if (error) throw error instanceof Error ? error : new Error(JSON.stringify(error));
  return data;
}
var PAGE_SIZE = 1e3;
async function loadTransactions(db, h, start, end) {
  const out = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await must(
      db.from("transactions").select(TX_JOB_COLUMNS).eq("household_id", h).gte("competence_month", start).lt("competence_month", end).is("deleted_at", null).order("id").range(from, from + PAGE_SIZE - 1)
    );
    out.push(...page);
    if (page.length < PAGE_SIZE) return out;
  }
}
function supabaseStore(db) {
  return {
    async listHouseholds() {
      const rows = await must(db.from("households").select("id").order("id"));
      return rows.map((r) => r.id);
    },
    async ensureMonth(householdId, month) {
      await must(
        db.rpc("job_ensure_month", { p_household: householdId, p_month: monthStart(month) })
      );
    },
    async loadHousehold(h, from, to) {
      const start = monthStart(from);
      const end = monthStart(addMonths(to, 1));
      const [categories, incomes, fixed, planned, budgets, transactions, pendingReview, settings] = await Promise.all([
        must(
          db.from("categories").select("id, name, kind").or(`household_id.is.null,household_id.eq.${h}`)
        ),
        must(
          db.from("income_sources").select("id, name, category_id, person_id").eq("household_id", h)
        ),
        must(
          db.from("fixed_expenses").select("id, name, category_id, person_id, payment_method").eq("household_id", h)
        ),
        must(
          db.from("planned_items").select(PLANNED_COLUMNS).eq("household_id", h).gte("competence_month", start).lt("competence_month", end)
        ),
        must(
          db.from("budgets").select("category_id, competence_month, limit_cents").eq("household_id", h).gte("competence_month", start).lt("competence_month", end)
        ),
        loadTransactions(db, h, start, end),
        must(
          db.from("transactions").select("id, amount_cents, created_at, possible_duplicate_of").eq("household_id", h).eq("confirmation_status", "pending_review").is("deleted_at", null)
        ),
        must(
          db.from("alert_settings").select(
            "budget_thresholds, pace_margin_pp, due_soon_days, income_late_days, disabled_kinds"
          ).eq("household_id", h)
        )
      ]);
      return {
        categories,
        incomes,
        fixed,
        rows: { planned, budgets, transactions },
        pendingReview,
        settings: settings[0] ?? null
      };
    },
    async insertAlerts(rows) {
      if (!rows.length) return [];
      return must(
        db.from("alerts").upsert(rows, { onConflict: "household_id,dedupe_key", ignoreDuplicates: true }).select("id, kind, severity, payload, impact_cents")
      );
    },
    async closingExists(h, month) {
      const rows = await must(
        db.from("monthly_closings").select("id").eq("household_id", h).eq("competence_month", monthStart(month))
      );
      return rows.length > 0;
    },
    async insertClosing(row) {
      await must(
        db.from("monthly_closings").upsert(row, { onConflict: "household_id,competence_month", ignoreDuplicates: true })
      );
    },
    async listSubscriptions(h) {
      return must(
        db.from("push_subscriptions").select("id, endpoint, p256dh, auth, show_details, failure_count").eq("household_id", h)
      );
    },
    async markNotified(ids) {
      if (!ids.length) return;
      await must(db.from("alerts").update({ notified_at: (/* @__PURE__ */ new Date()).toISOString() }).in("id", ids));
    },
    async recordDelivery(sub, result) {
      if (result === "gone" || result === "error" && sub.failure_count + 1 >= MAX_PUSH_FAILURES) {
        await must(db.from("push_subscriptions").delete().eq("id", sub.id));
      } else if (result === "ok") {
        await must(
          db.from("push_subscriptions").update({ failure_count: 0, last_success_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", sub.id)
        );
      } else {
        await must(
          db.from("push_subscriptions").update({ failure_count: sub.failure_count + 1 }).eq("id", sub.id)
        );
      }
    }
  };
}

// src/webpush.ts
var enc = new TextEncoder();
function b64urlEncode(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(text) {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - b64.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}
var RECORD_SIZE = 4096;
var MAX_PLAINTEXT = 3e3;
async function encryptPayload(sub, plaintext, opts = {}) {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error("Mensagem grande demais para push");
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("Chave p256dh inv\xE1lida");
  if (authSecret.length !== 16) throw new Error("Segredo auth inv\xE1lido");
  const local = opts.localKeys ?? await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits"
  ]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256)
  );
  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const record = concat(plaintext, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record)
  );
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}
async function vapidAuthorization(endpoint, keys, now = /* @__PURE__ */ new Date(), ttlSeconds = 12 * 3600) {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    enc.encode(
      JSON.stringify({
        aud,
        exp: Math.floor(now.getTime() / 1e3) + ttlSeconds,
        sub: keys.subject
      })
    )
  );
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    { ...keys.privateJwk, key_ops: ["sign"] },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(signingInput))
  );
  return `vapid t=${signingInput}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}
async function buildPushRequest(sub, payload, keys, opts = {}) {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)));
  return {
    url: sub.endpoint,
    init: {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, keys, opts.now),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(opts.ttlSeconds ?? 24 * 3600),
        Urgency: opts.urgency ?? "normal"
      },
      body
    }
  };
}
function classifyPushStatus(status) {
  if (status >= 200 && status < 300) return "ok";
  if (status === 404 || status === 410) return "gone";
  return "error";
}
async function sendPush(sub, payload, keys, fetchImpl = fetch) {
  const req = await buildPushRequest(sub, payload, keys);
  try {
    const res = await fetchImpl(req.url, req.init);
    return classifyPushStatus(res.status);
  } catch {
    return "error";
  }
}

// src/edge.ts
var json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8" }
});
function safeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
async function secret(db, name) {
  const { data, error } = await db.rpc("job_secret", { p_name: name });
  if (error) throw new Error(`job_secret: ${error.message}`);
  return data ?? null;
}
function parseVapid(raw) {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (typeof v.publicKey !== "string" || typeof v.subject !== "string" || !v.privateJwk?.d)
      return null;
    return v;
  } catch {
    return null;
  }
}
async function handleDailyCheck(req, deps) {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const url = deps.env.SUPABASE_URL;
  const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json(500, { error: "missing_env" });
  const db = deps.createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const expected = await secret(db, "contai_cron_secret");
  const given = req.headers.get("x-cron-secret") ?? "";
  if (!expected || !safeEqual(given, expected)) return json(401, { error: "unauthorized" });
  const vapid = parseVapid(await secret(db, "contai_vapid_private_jwk"));
  const fetchImpl = deps.fetch ?? fetch;
  const report = await runDailyCheck({
    store: supabaseStore(db),
    now: deps.now?.() ?? /* @__PURE__ */ new Date(),
    push: vapid ? (sub, msg) => sendPush(sub, msg, vapid, fetchImpl) : null
  });
  const summary = {
    ranAt: report.ranAt,
    households: report.households.length,
    newAlerts: report.households.reduce((n, h) => n + h.newAlerts, 0),
    pushed: report.households.reduce((n, h) => n + h.pushed, 0),
    closings: report.households.filter((h) => h.closed).length,
    errors: report.households.filter((h) => h.error).length,
    push: vapid ? "on" : "off"
  };
  for (const h of report.households)
    if (h.error) console.error("daily-check", h.householdId, h.error);
  return json(200, summary);
}
export {
  handleDailyCheck,
  parseVapid,
  safeEqual
};
