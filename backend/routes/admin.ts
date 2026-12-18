import express, { Request, Response } from 'express'
import { supabase } from '../lib/supabase'

const router = express.Router()

// GET /api/admin/warehouses - Get all warehouses for admin
router.get('/warehouses', async (req: Request, res: Response) => {
    try {
        const { data, error } = await supabase.from('warehouses').select('*').order('id')
        if (error) return res.status(500).json({ error: error.message })
        res.json({ warehouses: data || [] })
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch warehouses' })
    }
})

// POST /api/admin/warehouses - Add a new warehouse
router.post('/warehouses', async (req: Request, res: Response) => {
    try {
        const { id, name, zone, city, is_active } = req.body
        if (!id || !name || !zone || !city) {
            return res.status(400).json({ error: 'id, name, zone, and city are required' })
        }
        const { data, error } = await supabase
            .from('warehouses')
            .insert({ id, name, zone, city, is_active: is_active ?? true })
            .select()
            .single()
        if (error) return res.status(500).json({ error: error.message })
        res.json({ message: 'Warehouse created', warehouse: data })
    } catch (e) {
        res.status(500).json({ error: 'Failed to create warehouse' })
    }
})

// PUT /api/admin/warehouses/:id - Update a warehouse
router.put('/warehouses/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params
        const { name, zone, city, is_active } = req.body
        const updates: any = {}
        if (name !== undefined) updates.name = name
        if (zone !== undefined) updates.zone = zone
        if (city !== undefined) updates.city = city
        if (is_active !== undefined) updates.is_active = is_active

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'Nothing to update' })
        }

        const { data, error } = await supabase
            .from('warehouses')
            .update(updates)
            .eq('id', id)
            .select()
            .single()
        if (error) return res.status(500).json({ error: error.message })
        res.json({ message: 'Warehouse updated', warehouse: data })
    } catch (e) {
        res.status(500).json({ error: 'Failed to update warehouse' })
    }
})

// POST /api/admin/warehouse-setup - Combined Warehouse & Metric Logic
router.post('/warehouse-setup', async (req: Request, res: Response) => {
    try {
        const { warehouse, metrics } = req.body

        if (!warehouse || !metrics) {
            return res.status(400).json({ error: 'Both warehouse and metrics data required' })
        }

        // 1. Upsert Warehouse
        const { data: whData, error: whError } = await supabase
            .from('warehouses')
            .upsert({
                id: warehouse.id,
                name: warehouse.name,
                zone: warehouse.zone,
                city: warehouse.city,
                is_active: warehouse.is_active ?? true
            })
            .select()
            .single()

        if (whError) return res.status(500).json({ error: `Warehouse Error: ${whError.message}` })

        // 2. Process Metrics (Calculate Rolling Avg & Predicted Score)
        const { metric_id, staff_count, hours_of_day, day_of_week, order_volume } = metrics

        // Fetch last 7 days of snapshots for rolling avg
        const startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        const { data: snapshots } = await supabase
            .from('metric_snapshots')
            .select('timestamp, metric_tree')
            .eq('warehouse_id', warehouse.id)
            .gte('timestamp', startDate)

        const scores: number[] = []
        for (const snap of (snapshots || [])) {
            const metricData = snap.metric_tree?.[metric_id]
            if (metricData && metricData.score !== undefined) {
                scores.push(metricData.score)
            }
        }

        const rolling_7d_avg = scores.length > 0 ? +(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : 0

        // Calculate Prediction via ML Engine (score.py)
        let predicted_score = 0
        let status = 'active'

        try {
            const mlRes = await fetch('http://localhost:5001/api/calculate-score', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    metric_id,
                    rolling_avg_7d: rolling_7d_avg,
                    staff_count,
                    hour_of_day: hours_of_day,
                    day_of_week,
                    orders_volume: order_volume
                })
            })

            if (mlRes.ok) {
                const mlData: any = await mlRes.json()
                predicted_score = mlData.score
            } else {
                console.warn('ML Engine calculation failed, falling back to heuristic')
                // Fallback if ML fails
                const staffFactor = Math.min(staff_count / 50, 1.2)
                const isPeakHour = hours_of_day >= 9 && hours_of_day <= 18
                const hourFactor = isPeakHour ? 1.1 : 0.9
                const isWeekday = day_of_week >= 1 && day_of_week <= 5
                const dayFactor = isWeekday ? 1.0 : 0.85
                const volumeFactor = order_volume ? Math.min(Math.max(1 - ((order_volume - 1000) / 5000), 0.8), 1.1) : 1.0
                predicted_score = +(Math.min(rolling_7d_avg * staffFactor * hourFactor * dayFactor * volumeFactor, 100)).toFixed(2)
            }
        } catch (err) {
            console.error('Error calling ML Engine:', err)
            // Fallback
            const staffFactor = Math.min(staff_count / 50, 1.2)
            const isPeakHour = hours_of_day >= 9 && hours_of_day <= 18
            const hourFactor = isPeakHour ? 1.1 : 0.9
            const isWeekday = day_of_week >= 1 && day_of_week <= 5
            const dayFactor = isWeekday ? 1.0 : 0.85
            const volumeFactor = order_volume ? Math.min(Math.max(1 - ((order_volume - 1000) / 5000), 0.8), 1.1) : 1.0
            predicted_score = +(Math.min(rolling_7d_avg * staffFactor * hourFactor * dayFactor * volumeFactor, 100)).toFixed(2)
        }

        status = predicted_score >= 80 ? 'healthy' : predicted_score >= 60 ? 'warn' : 'critical'

        // 3. Create New Snapshot with Predicted Data
        // We'll create a basic metric tree where the selected metric uses the predicted score
        // For other metrics, we'll default to 0 or carry over if we had full tree logic (simplified here)
        // 3. Create New Snapshot with Full Metric Tree
        // Generate a realistic tree based on the predicted POI score
        const baseScore = predicted_score

        // Helper to generate a score close to a target with some variance
        const vary = (base: number, variance: number = 5) => {
            const val = base + (Math.random() * variance * 2 - variance)
            return Math.min(Math.max(val, 0), 100)
        }

        const getStatus = (s: number) => s >= 80 ? 'healthy' : s >= 60 ? 'warn' : 'critical'

        // Generate node data
        const poiScore = baseScore
        const otdScore = vary(poiScore, 5) // On-time delivery correlated with POI
        const oaScore = vary(95, 3)        // Order accuracy usually high
        const dfrScore = vary(98, 2)       // Damage free rate usually high

        const wptScore = vary(otdScore, 5) // Warehouse processing affects OTD
        const ttScore = vary(otdScore, 5)  // Transit time affects OTD

        const pickScore = vary(wptScore, 5)
        const labelScore = vary(wptScore, 3)
        const packScore = vary(wptScore, 5)

        const metricTree: any = {
            poi: {
                name: 'Perfect Order Index',
                score: poiScore,
                status: getStatus(poiScore),
                impactWeight: 1.0
            },
            otd: {
                name: 'On-Time Delivery',
                score: otdScore,
                status: getStatus(otdScore),
                impactWeight: 0.5
            },
            oa: {
                name: 'Order Accuracy',
                score: oaScore,
                status: getStatus(oaScore),
                impactWeight: 0.3
            },
            dfr: {
                name: 'Damage Free Rate',
                score: dfrScore,
                status: getStatus(dfrScore),
                impactWeight: 0.2
            },
            wpt: {
                name: 'Warehouse Proc. Time',
                score: wptScore,
                status: getStatus(wptScore),
                impactWeight: 0.6
            },
            tt: {
                name: 'Transit Time',
                score: ttScore,
                status: getStatus(ttScore),
                impactWeight: 0.4
            },
            pick: {
                name: 'Picking Efficiency',
                score: pickScore,
                status: getStatus(pickScore),
                impactWeight: 0.4
            },
            label: {
                name: 'Label Gen. Time',
                score: labelScore,
                status: getStatus(labelScore),
                impactWeight: 0.2
            },
            pack: {
                name: 'Packing Efficiency',
                score: packScore,
                status: getStatus(packScore),
                impactWeight: 0.4
            }
        }

        await supabase.from('metric_snapshots').insert({
            warehouse_id: warehouse.id,
            timestamp: new Date().toISOString(),
            root_score: predicted_score,
            root_status: status,
            metric_tree: metricTree
        })

        res.json({
            message: 'Warehouse and metrics updated successfully',
            warehouse: whData,
            result: { rolling_7d_avg, predicted_score }
        })

    } catch (e) {
        console.error('Setup error:', e)
        res.status(500).json({ error: 'Failed to complete setup' })
    }
})

// GET /api/admin/metrics/:warehouseId - Get latest snapshot for a warehouse
router.get('/metrics/:warehouseId', async (req: Request, res: Response) => {
    try {
        const { warehouseId } = req.params
        const { data, error } = await supabase
            .from('metric_snapshots')
            .select('*')
            .eq('warehouse_id', warehouseId)
            .order('timestamp', { ascending: false })
            .limit(1)
            .single()

        if (error || !data) return res.json({ snapshot: null })
        res.json({ snapshot: data })
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch metrics' })
    }
})

// PUT /api/admin/metrics/:warehouseId - Update metric tree scores
router.put('/metrics/:warehouseId', async (req: Request, res: Response) => {
    try {
        const { warehouseId } = req.params
        const { metricTree } = req.body

        if (!metricTree) return res.status(400).json({ error: 'metricTree is required' })

        const rootScore = metricTree.poi?.score ?? 0
        const rootStatus = rootScore >= 80 ? 'healthy' : rootScore >= 60 ? 'warn' : 'critical'

        const { data, error } = await supabase
            .from('metric_snapshots')
            .insert({
                warehouse_id: warehouseId,
                timestamp: new Date().toISOString(),
                root_score: rootScore,
                root_status: rootStatus,
                metric_tree: metricTree
            })
            .select()
            .single()

        if (error) return res.status(500).json({ error: error.message })
        res.json({ message: 'Metrics updated successfully', snapshot: data })
    } catch (e) {
        res.status(500).json({ error: 'Failed to update metrics' })
    }
})

// POST /api/admin/rolling-avg - Calculate rolling 7-day average for a metric
router.post('/rolling-avg', async (req: Request, res: Response) => {
    try {
        const { warehouse_id, metric_id, staff_count, hours_of_day, day_of_week } = req.body

        if (!warehouse_id || !metric_id || staff_count === undefined || hours_of_day === undefined || day_of_week === undefined) {
            return res.status(400).json({ error: 'All fields are required: warehouse_id, metric_id, staff_count, hours_of_day, day_of_week' })
        }

        // Fetch last 7 days of snapshots for this warehouse
        const startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        const { data: snapshots, error } = await supabase
            .from('metric_snapshots')
            .select('timestamp, metric_tree')
            .eq('warehouse_id', warehouse_id)
            .gte('timestamp', startDate)
            .order('timestamp', { ascending: true })

        if (error) return res.status(500).json({ error: error.message })

        // Extract the specific metric scores from each snapshot
        const scores: number[] = []
        for (const snap of (snapshots || [])) {
            const metricData = snap.metric_tree?.[metric_id]
            if (metricData && metricData.score !== undefined) {
                scores.push(metricData.score)
            }
        }

        // Calculate rolling 7-day average
        const rolling_7d_avg = scores.length > 0 ? +(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : 0

        // Operational factor: adjust prediction based on staffing and time
        // More staff → higher score, peak hours (10-18) → higher throughput
        const staffFactor = Math.min(staff_count / 50, 1.2)  // normalized around 50 staff
        const isPeakHour = hours_of_day >= 9 && hours_of_day <= 18
        const hourFactor = isPeakHour ? 1.1 : 0.9
        const isWeekday = day_of_week >= 1 && day_of_week <= 5
        const dayFactor = isWeekday ? 1.0 : 0.85

        const predicted_score = +(Math.min(rolling_7d_avg * staffFactor * hourFactor * dayFactor, 100)).toFixed(2)

        res.json({ rolling_7d_avg, predicted_score })
    } catch (e) {
        console.error('Rolling avg error:', e)
        res.status(500).json({ error: 'Failed to calculate rolling average' })
    }
})

// GET /api/admin/alerts - Get all alerts
router.get('/alerts', async (req: Request, res: Response) => {
    try {
        const { data, error } = await supabase
            .from('alerts')
            .select('*')
            .order('created_at', { ascending: false })
        if (error) return res.status(500).json({ error: error.message })
        res.json({ alerts: data || [] })
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch alerts' })
    }
})

// PUT /api/admin/alerts/:id/resolve - Resolve an alert
router.put('/alerts/:id/resolve', async (req: Request, res: Response) => {
    try {
        const { id } = req.params
        const { data, error } = await supabase
            .from('alerts')
            .update({ resolved_at: new Date().toISOString() })
            .eq('id', id)
            .select()
            .single()

        if (error) return res.status(500).json({ error: error.message })
        res.json({ message: 'Alert resolved', alert: data })
    } catch (e) {
        res.status(500).json({ error: 'Failed to resolve alert' })
    }
})

// DELETE /api/admin/alerts/:id - Delete an alert
router.delete('/alerts/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params
        const { error } = await supabase.from('alerts').delete().eq('id', id)
        if (error) return res.status(500).json({ error: error.message })
        res.json({ message: 'Alert deleted' })
    } catch (e) {
        res.status(500).json({ error: 'Failed to delete alert' })
    }
})

// GET /api/admin/logs - Get system logs (agent_logs)
router.get('/logs', async (req: Request, res: Response) => {
    try {
        const { limit = 50 } = req.query
        const { data, error } = await supabase
            .from('agent_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(parseInt(limit as string))
        if (error) return res.status(500).json({ error: error.message })
        res.json({ logs: data || [] })
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch logs' })
    }
})

export default router
