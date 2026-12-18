import express, { Request, Response } from 'express'
import { supabase } from '../lib/supabase'

const router = express.Router()

// Helper function to enrich metric tree with definitions
function enrichMetricTree(tree: any, metricMap: Map<string, any>): any {
  if (!tree || typeof tree !== 'object') return tree

  const enriched: any = {}
  for (const [key, value] of Object.entries(tree)) {
    if (value && typeof value === 'object' && metricMap.has(key)) {
      enriched[key] = { ...value, _definition: metricMap.get(key) }
    } else {
      enriched[key] = value
    }
  }
  return enriched
}

// GET /api/tree - Get latest metric tree for all warehouses
router.get('/', async (req: Request, res: Response) => {
  try {
    const { warehouseId } = req.query

    let snapshotQuery = supabase
      .from('metric_snapshots')
      .select('*')
      .order('timestamp', { ascending: false })

    if (warehouseId) {
      snapshotQuery = snapshotQuery.eq('warehouse_id', warehouseId as string)
    }

    const [
      { data: warehouses, error: whError },
      { data: allSnapshots, error: snapError },
      { data: metricDefs }
    ] = await Promise.all([
      supabase.from('warehouses').select('*').eq('is_active', true).order('id', { ascending: true }),
      snapshotQuery,
      supabase.from('metric_definitions').select('*')
    ])

    if (whError) {
      console.error('Warehouses query error:', whError)
      return res.status(500).json({ error: 'Failed to fetch warehouses' })
    }

    if (snapError) {
      console.error('Snapshots query error:', snapError)
      return res.status(500).json({ error: 'Failed to fetch snapshots' })
    }

    // Deduplicate: keep only the latest snapshot per warehouse
    const latestByWarehouse = new Map<string, any>()
    for (const snapshot of allSnapshots || []) {
      if (!latestByWarehouse.has(snapshot.warehouse_id)) {
        latestByWarehouse.set(snapshot.warehouse_id, snapshot)
      }
    }
    const snapshots = Array.from(latestByWarehouse.values())

    const metricMap = new Map()
    for (const def of metricDefs || []) {
      metricMap.set(def.metric_id, def)
    }

    // Enrich snapshots with metric definitions
    const enrichedSnapshots = snapshots.map((snapshot: any) => ({
      ...snapshot,
      warehouseId: snapshot.warehouse_id,
      metricTree: enrichMetricTree(snapshot.metric_tree, metricMap),
      rootScore: snapshot.root_score,
      rootStatus: snapshot.root_status,
    }))

    res.json({
      warehouses: (warehouses || []).map((w: any) => ({ ...w, _id: w.id })),
      snapshots: enrichedSnapshots,
      timestamp: new Date().toISOString()
    })

  } catch (error) {
    console.error('Tree API error:', error)
    res.status(500).json({ error: 'Failed to fetch metric tree' })
  }
})

// GET /api/tree/trend/:metricId - Get trend data for specific metric
router.get('/trend/:metricId', async (req: Request, res: Response) => {
  try {
    const { metricId } = req.params
    const { warehouseId, days = 7 } = req.query

    if (!warehouseId) {
      return res.status(400).json({ error: 'warehouseId is required' })
    }

    const startDate = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000).toISOString()

    const { data: snapshots, error } = await supabase
      .from('metric_snapshots')
      .select('timestamp, metric_tree')
      .eq('warehouse_id', warehouseId as string)
      .gte('timestamp', startDate)
      .order('timestamp', { ascending: true })

    if (error) {
      console.error('Trend query error:', error)
      return res.status(500).json({ error: 'Failed to fetch trend data' })
    }

    const trendData = (snapshots || [])
      .filter((s: any) => s.metric_tree && s.metric_tree[metricId])
      .map((s: any) => ({
        date: s.timestamp.split('T')[0],
        score: s.metric_tree[metricId].score,
        timestamp: s.timestamp
      }))

    res.json({
      metricId,
      warehouseId,
      data: trendData,
      period: `${days} days`
    })

  } catch (error) {
    console.error('Trend API error:', error)
    res.status(500).json({ error: 'Failed to fetch trend data' })
  }
})

// GET /api/tree/:warehouseId - Get tree for specific warehouse
router.get('/:warehouseId', async (req: Request, res: Response) => {
  try {
    const { warehouseId } = req.params
    const { days = 7 } = req.query
    const startDate = new Date(Date.now() - Number(days) * 24 * 60 * 60 * 1000).toISOString()

    const [
      { data: warehouse, error: whError },
      { data: latestSnapshot },
      { data: historicalData },
      { data: metricDefs }
    ] = await Promise.all([
      supabase.from('warehouses').select('*').eq('id', warehouseId).single(),
      supabase.from('metric_snapshots').select('*').eq('warehouse_id', warehouseId).order('timestamp', { ascending: false }).limit(1).single(),
      supabase.from('metric_snapshots').select('*').eq('warehouse_id', warehouseId).gte('timestamp', startDate).order('timestamp', { ascending: true }),
      supabase.from('metric_definitions').select('*')
    ])

    if (whError || !warehouse) {
      return res.status(404).json({ error: 'Warehouse not found' })
    }

    if (!latestSnapshot) {
      return res.status(404).json({ error: 'No data found for warehouse' })
    }

    res.json({
      warehouse,
      snapshot: {
        ...latestSnapshot,
        warehouseId: latestSnapshot.warehouse_id,
        metricTree: latestSnapshot.metric_tree,
        rootScore: latestSnapshot.root_score,
        rootStatus: latestSnapshot.root_status,
      },
      historical: historicalData || [],
      metricDefinitions: metricDefs || []
    })

  } catch (error) {
    console.error('Warehouse tree error:', error)
    res.status(500).json({ error: 'Failed to fetch warehouse data' })
  }
})

export default router
