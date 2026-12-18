import crypto from 'crypto'

type Row = Record<string, any>

interface QueryResult {
  data: any
  error: any
  count?: number | null
}

function createInitialData(): Record<string, Row[]> {
  const now = new Date()

  const warehouses: Row[] = [
    { id: 'wh_001', name: 'Bangalore Central', zone: 'South', city: 'Bangalore', is_active: true, created_at: now.toISOString(), updated_at: now.toISOString() },
    { id: 'wh_002', name: 'Delhi North Hub', zone: 'North', city: 'Delhi', is_active: true, created_at: now.toISOString(), updated_at: now.toISOString() },
    { id: 'wh_003', name: 'Mumbai West', zone: 'West', city: 'Mumbai', is_active: true, created_at: now.toISOString(), updated_at: now.toISOString() },
  ]

  const metric_definitions: Row[] = [
    { id: 'def_1', metric_id: 'poi', name: 'Perfect Order Index', parent_id: null, impact_weight: 1.0, threshold_warn: 80, threshold_crit: 60, unit: '%' },
    { id: 'def_2', metric_id: 'otd', name: 'On-Time Delivery', parent_id: 'poi', impact_weight: 0.60, threshold_warn: 85, threshold_crit: 70, unit: '%' },
    { id: 'def_3', metric_id: 'oa', name: 'Order Accuracy', parent_id: 'poi', impact_weight: 0.25, threshold_warn: 95, threshold_crit: 88, unit: '%' },
    { id: 'def_4', metric_id: 'dfr', name: 'Damage Free Rate', parent_id: 'poi', impact_weight: 0.15, threshold_warn: 97, threshold_crit: 90, unit: '%' },
    { id: 'def_5', metric_id: 'wpt', name: 'Warehouse Processing', parent_id: 'otd', impact_weight: 0.55, threshold_warn: 80, threshold_crit: 60, unit: '%' },
    { id: 'def_6', metric_id: 'tt', name: 'Transit Time', parent_id: 'otd', impact_weight: 0.45, threshold_warn: 85, threshold_crit: 70, unit: '%' },
    { id: 'def_7', metric_id: 'pick', name: 'Picking Time', parent_id: 'wpt', impact_weight: 0.30, threshold_warn: 90, threshold_crit: 70, unit: '%' },
    { id: 'def_8', metric_id: 'label', name: 'Label Generation', parent_id: 'wpt', impact_weight: 0.40, threshold_warn: 90, threshold_crit: 60, unit: 'hrs' },
    { id: 'def_9', metric_id: 'pack', name: 'Packing Speed', parent_id: 'wpt', impact_weight: 0.30, threshold_warn: 90, threshold_crit: 70, unit: '%' },
  ]

  const dailyScores = [
    { day: -6, label: 95, wpt: 92, otd: 90, poi: 93 },
    { day: -5, label: 94, wpt: 91, otd: 89, poi: 92 },
    { day: -4, label: 92, wpt: 89, otd: 87, poi: 91 },
    { day: -3, label: 88, wpt: 82, otd: 80, poi: 87 },
    { day: -2, label: 61, wpt: 55, otd: 60, poi: 76 },
    { day: -1, label: 12, wpt: 25, otd: 48, poi: 69 },
    { day: 0, label: 5, wpt: 18, otd: 45, poi: 67 },
  ]

  const metric_snapshots: Row[] = []
  let snapIdx = 1

  for (const day of dailyScores) {
    const ts = new Date(now)
    ts.setDate(ts.getDate() + day.day)
    ts.setHours(9, 30, 0, 0)

    const labelStatus = day.label < 60 ? 'critical' : day.label < 90 ? 'warn' : 'healthy'
    const wptStatus = day.wpt < 60 ? 'critical' : day.wpt < 80 ? 'warn' : 'healthy'
    const otdStatus = day.otd < 70 ? 'critical' : day.otd < 85 ? 'warn' : 'healthy'
    const poiStatus = day.poi < 60 ? 'critical' : day.poi < 80 ? 'warn' : 'healthy'

    metric_snapshots.push({
      id: `snap_${snapIdx++}`,
      warehouse_id: 'wh_001',
      timestamp: ts.toISOString(),
      root_score: day.poi,
      root_status: poiStatus,
      created_at: ts.toISOString(),
      metric_tree: {
        poi: { score: day.poi, status: poiStatus, name: 'Perfect Order Index' },
        otd: { score: day.otd, status: otdStatus, name: 'On-Time Delivery', impactWeight: 0.60 },
        oa: { score: 99, status: 'healthy', name: 'Order Accuracy', impactWeight: 0.25 },
        dfr: { score: 99.5, status: 'healthy', name: 'Damage Free Rate', impactWeight: 0.15 },
        wpt: { score: day.wpt, status: wptStatus, name: 'Warehouse Processing', avgTime: day.day === 0 ? '6.2hrs' : '32min', target: '30min', impactWeight: 0.55 },
        tt: { score: 95, status: 'healthy', name: 'Transit Time', impactWeight: 0.45 },
        pick: { score: 98, status: 'healthy', name: 'Picking Time', impactWeight: 0.30 },
        pack: { score: 96, status: 'healthy', name: 'Packing Speed', impactWeight: 0.30 },
        label: {
          score: day.label,
          status: labelStatus,
          name: 'Label Generation',
          impactWeight: 0.40,
          ...(day.day === 0 ? { avgTime: '6.2hrs', errorCode: '401_UNAUTHORIZED', affectedZone: 'North' } : {}),
        },
      },
    })
  }

  const addHealthySnapshots = (warehouseId: string, baseScore: number) => {
    for (let d = -6; d <= 0; d++) {
      const ts = new Date(now)
      ts.setDate(ts.getDate() + d)
      ts.setHours(9, 30, 0, 0)
      const score = Number((baseScore + (d * 0.2)).toFixed(1))
      metric_snapshots.push({
        id: `snap_${snapIdx++}`,
        warehouse_id: warehouseId,
        timestamp: ts.toISOString(),
        root_score: score,
        root_status: score >= 85 ? 'healthy' : 'warn',
        created_at: ts.toISOString(),
        metric_tree: {
          poi: { score, status: score >= 85 ? 'healthy' : 'warn', name: 'Perfect Order Index' },
          otd: { score: Number((score + 1.2).toFixed(1)), status: 'healthy', name: 'On-Time Delivery', impactWeight: 0.60 },
          oa: { score: 98.5, status: 'healthy', name: 'Order Accuracy', impactWeight: 0.25 },
          dfr: { score: 99.2, status: 'healthy', name: 'Damage Free Rate', impactWeight: 0.15 },
          wpt: { score: Number((score - 1.5).toFixed(1)), status: 'healthy', name: 'Warehouse Processing', avgTime: '24min', target: '30min', impactWeight: 0.55 },
          tt: { score: 94.0, status: 'healthy', name: 'Transit Time', impactWeight: 0.45 },
          pick: { score: 95.0, status: 'healthy', name: 'Picking Time', impactWeight: 0.30 },
          pack: { score: 93.5, status: 'healthy', name: 'Packing Speed', impactWeight: 0.30 },
          label: { score: 96.0, status: 'healthy', name: 'Label Generation', impactWeight: 0.40 },
        },
      })
    }
  }

  addHealthySnapshots('wh_002', 94.5)
  addHealthySnapshots('wh_003', 89.2)

  const alerts: Row[] = [
    {
      id: 'alert_1',
      warehouse_id: 'wh_001',
      metric_id: 'label',
      severity: 'critical',
      score: 5,
      ai_summary: 'Label Generation dropped to 5% (6.2hrs avg) due to 401_UNAUTHORIZED carrier API error in North zone.',
      resolved_at: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
    {
      id: 'alert_2',
      warehouse_id: 'wh_001',
      metric_id: 'wpt',
      severity: 'critical',
      score: 18,
      ai_summary: 'Warehouse Processing Time degraded to 18% impacted by upstream Label Generation bottleneck.',
      resolved_at: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
  ]

  const agent_logs: Row[] = []

  return { warehouses, metric_definitions, metric_snapshots, alerts, agent_logs }
}

const db: Record<string, Row[]> = createInitialData()

function projectColumns(row: Row, selectStr?: string): Row {
  if (!selectStr || selectStr.trim() === '*') return { ...row }
  const cols = selectStr.split(',').map((c) => c.trim()).filter(Boolean)
  const projected: Row = {}
  for (const col of cols) {
    if (col in row) projected[col] = row[col]
  }
  return projected
}

class LocalQueryBuilder implements PromiseLike<QueryResult> {
  private table: string
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private selectCols = '*'
  private selectOpts: { count?: string; head?: boolean } = {}
  private payload: any = null
  private filters: Array<(row: Row) => boolean> = []
  private orderBy: { col: string; ascending: boolean } | null = null
  private limitCount: number | null = null
  private expectSingle = false
  private returnAfterWrite = false

  constructor(table: string) {
    this.table = table
    if (!db[this.table]) db[this.table] = []
  }

  select(cols = '*', opts: { count?: string; head?: boolean } = {}) {
    if (this.op === 'insert' || this.op === 'update' || this.op === 'upsert') {
      this.returnAfterWrite = true
      this.selectCols = cols
      return this
    }
    this.op = 'select'
    this.selectCols = cols
    this.selectOpts = opts
    return this
  }

  insert(rows: Row | Row[]) {
    this.op = 'insert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    return this
  }

  update(patch: Row) {
    this.op = 'update'
    this.payload = patch
    return this
  }

  upsert(rows: Row | Row[]) {
    this.op = 'upsert'
    this.payload = Array.isArray(rows) ? rows : [rows]
    return this
  }

  delete() {
    this.op = 'delete'
    return this
  }

  is(col: string, val: any) {
    this.filters.push((r) => r[col] === val)
    return this
  }

  eq(col: string, val: any) {
    this.filters.push((r) => r[col] === val)
    return this
  }

  neq(col: string, val: any) {
    this.filters.push((r) => r[col] !== val)
    return this
  }

  gte(col: string, val: any) {
    this.filters.push((r) => r[col] >= val)
    return this
  }

  lte(col: string, val: any) {
    this.filters.push((r) => r[col] <= val)
    return this
  }

  gt(col: string, val: any) {
    this.filters.push((r) => r[col] > val)
    return this
  }

  lt(col: string, val: any) {
    this.filters.push((r) => r[col] < val)
    return this
  }

  in(col: string, vals: any[]) {
    this.filters.push((r) => vals.includes(r[col]))
    return this
  }

  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orderBy = { col, ascending: opts.ascending !== false }
    return this
  }

  limit(n: number) {
    this.limitCount = n
    return this
  }

  single() {
    this.expectSingle = true
    return this
  }

  maybeSingle() {
    this.expectSingle = true
    return this
  }

  private execute(): QueryResult {
    const tableRows = db[this.table] || []
    const matches = (r: Row) => this.filters.every((fn) => fn(r))

    if (this.op === 'select') {
      let rows = tableRows.filter(matches)
      if (this.orderBy) {
        const { col, ascending } = this.orderBy
        rows = [...rows].sort((a, b) => {
          if (a[col] < b[col]) return ascending ? -1 : 1
          if (a[col] > b[col]) return ascending ? 1 : -1
          return 0
        })
      }
      const totalCount = rows.length
      if (this.limitCount !== null) {
        rows = rows.slice(0, this.limitCount)
      }
      if (this.selectOpts.head) {
        return { data: null, error: null, count: totalCount }
      }
      const projected = rows.map((r) => projectColumns(r, this.selectCols))
      if (this.expectSingle) {
        if (projected.length === 0) {
          return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: totalCount }
        }
        return { data: projected[0], error: null, count: totalCount }
      }
      return { data: projected, error: null, count: totalCount }
    }

    if (this.op === 'insert') {
      const nowIso = new Date().toISOString()
      const inserted: Row[] = []
      for (const item of this.payload) {
        const newRow: Row = {
          id: item.id || crypto.randomUUID(),
          created_at: item.created_at || nowIso,
          updated_at: item.updated_at || nowIso,
          ...item,
        }
        tableRows.push(newRow)
        inserted.push(projectColumns(newRow, this.selectCols))
      }
      if (this.expectSingle) {
        return { data: inserted[0] || null, error: null }
      }
      return { data: this.returnAfterWrite ? inserted : inserted, error: null }
    }

    if (this.op === 'update') {
      const nowIso = new Date().toISOString()
      const updated: Row[] = []
      for (const row of tableRows) {
        if (matches(row)) {
          Object.assign(row, this.payload, { updated_at: nowIso })
          updated.push(projectColumns(row, this.selectCols))
        }
      }
      if (this.expectSingle) {
        if (updated.length === 0) {
          return { data: null, error: { message: 'Row not found', code: 'PGRST116' } }
        }
        return { data: updated[0], error: null }
      }
      return { data: updated, error: null }
    }

    if (this.op === 'upsert') {
      const nowIso = new Date().toISOString()
      const results: Row[] = []
      for (const item of this.payload) {
        const idx = tableRows.findIndex((r) => (item.id && r.id === item.id) || (item.metric_id && r.metric_id === item.metric_id))
        if (idx >= 0) {
          Object.assign(tableRows[idx], item, { updated_at: nowIso })
          results.push(projectColumns(tableRows[idx], this.selectCols))
        } else {
          const newRow = { id: item.id || crypto.randomUUID(), created_at: nowIso, updated_at: nowIso, ...item }
          tableRows.push(newRow)
          results.push(projectColumns(newRow, this.selectCols))
        }
      }
      if (this.expectSingle) return { data: results[0] || null, error: null }
      return { data: results, error: null }
    }

    if (this.op === 'delete') {
      const remaining = tableRows.filter((r) => !matches(r))
      db[this.table] = remaining
      return { data: [], error: null }
    }

    return { data: null, error: null }
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected)
  }
}

export const localSupabase = {
  from(table: string) {
    return new LocalQueryBuilder(table)
  },
}
