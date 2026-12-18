import express, { Request, Response } from 'express'
import PDFDocument from 'pdfkit'
import { supabase } from '../lib/supabase'

const router = express.Router()

const METRIC_NAMES: Record<string, string> = {
  poi: 'Perfect Order Index',
  otd: 'On-Time Delivery',
  oa: 'Order Accuracy',
  dfr: 'Damage Free Rate',
  wpt: 'Warehouse Processing',
  tt: 'Transit Time',
  pick: 'Picking Time',
  label: 'Label Generation',
  pack: 'Packing Speed',
}

function escapeCsv(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value)
  return `"${str.replace(/"/g, '""')}"`
}

function calculateSummary(snapshots: any[], alerts: any[]) {
  if (snapshots.length === 0) {
    return {
      avgScore: '0.00',
      minScore: 0,
      maxScore: 0,
      criticalIncidents: 0,
      totalAlerts: alerts.length,
      dataPoints: 0,
    }
  }

  const scores = snapshots.map((s: any) => Number(s.root_score) || 0)
  const criticalIncidents = alerts.filter((a: any) => a.severity === 'critical').length

  return {
    avgScore: (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2),
    minScore: Math.min(...scores),
    maxScore: Math.max(...scores),
    criticalIncidents,
    totalAlerts: alerts.length,
    dataPoints: snapshots.length,
  }
}

function convertToCSV(data: any): string {
  const headers = [
    'Timestamp',
    'Record Type',
    'Root Score (POI)',
    'Status',
    'OTD',
    'OA',
    'DFR',
    'WPT',
    'TT',
    'Picking',
    'Packing',
    'Label',
    'Alert Metric',
    'Alert Severity',
    'Summary',
  ]

  const timeline: any[] = []

  for (const s of data.snapshots || []) {
    const t = s.metricTree || {}
    timeline.push({
      date: s.timestamp,
      type: 'SNAPSHOT',
      rootScore: s.rootScore ?? '',
      rootStatus: s.rootStatus ?? '',
      otd: t.otd?.score ?? '',
      oa: t.oa?.score ?? '',
      dfr: t.dfr?.score ?? '',
      wpt: t.wpt?.score ?? '',
      tt: t.tt?.score ?? '',
      pick: t.pick?.score ?? '',
      pack: t.pack?.score ?? '',
      label: t.label?.score ?? '',
      metricId: '',
      severity: '',
      summary: '',
    })
  }

  for (const a of data.alerts || []) {
    timeline.push({
      date: a.createdAt,
      type: 'ALERT',
      rootScore: a.score ?? '',
      rootStatus: a.resolvedAt ? 'resolved' : 'active',
      otd: '',
      oa: '',
      dfr: '',
      wpt: '',
      tt: '',
      pick: '',
      pack: '',
      label: '',
      metricId: a.metricId || '',
      severity: a.severity || '',
      summary: a.aiSummary || '',
    })
  }

  timeline.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  const rows = [headers.join(',')]
  for (const item of timeline) {
    rows.push(
      [
        escapeCsv(item.date),
        escapeCsv(item.type),
        escapeCsv(item.rootScore),
        escapeCsv(item.rootStatus),
        escapeCsv(item.otd),
        escapeCsv(item.oa),
        escapeCsv(item.dfr),
        escapeCsv(item.wpt),
        escapeCsv(item.tt),
        escapeCsv(item.pick),
        escapeCsv(item.pack),
        escapeCsv(item.label),
        escapeCsv(item.metricId),
        escapeCsv(item.severity),
        escapeCsv(item.summary),
      ].join(',')
    )
  }

  return rows.join('\n')
}

// GET /api/reports/warehouse/:warehouseId - Generate warehouse report JSON
router.get('/warehouse/:warehouseId', async (req: Request, res: Response) => {
  try {
    const { warehouseId } = req.params
    const days = Number(req.query.days) || 7
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    const [{ data: warehouse, error: whError }, { data: snapshots }, { data: alerts }] =
      await Promise.all([
        supabase.from('warehouses').select('*').eq('id', warehouseId).single(),
        supabase
          .from('metric_snapshots')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .gte('timestamp', startDate)
          .order('timestamp', { ascending: true }),
        supabase
          .from('alerts')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .is('resolved_at', null)
          .order('created_at', { ascending: false }),
      ])

    if (whError || !warehouse) {
      return res.status(404).json({ error: 'Warehouse not found' })
    }

    const summary = calculateSummary(snapshots || [], alerts || [])

    res.json({
      warehouse,
      period: `${days} days`,
      summary,
      snapshots: snapshots || [],
      alerts: alerts || [],
      generatedAt: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Report generation error:', error)
    res.status(500).json({ error: 'Failed to generate report' })
  }
})

// GET /api/reports/export/:warehouseId - Export data as CSV or JSON
router.get('/export/:warehouseId', async (req: Request, res: Response) => {
  try {
    const { warehouseId } = req.params
    const format = String(req.query.format || 'json').toLowerCase()
    const days = Number(req.query.days) || 30
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    const [{ data: warehouse, error: whError }, { data: snapshots }, { data: alerts }] =
      await Promise.all([
        supabase.from('warehouses').select('*').eq('id', warehouseId).single(),
        supabase
          .from('metric_snapshots')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .gte('timestamp', startDate)
          .order('timestamp', { ascending: true }),
        supabase
          .from('alerts')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .gte('created_at', startDate)
          .order('created_at', { ascending: true }),
      ])

    if (whError || !warehouse) {
      return res.status(404).json({ error: 'Warehouse not found' })
    }

    const exportData = {
      warehouse,
      exportDate: new Date().toISOString(),
      snapshots: (snapshots || []).map((s: any) => ({
        timestamp: s.timestamp,
        rootScore: s.root_score,
        rootStatus: s.root_status,
        metricTree: s.metric_tree,
      })),
      alerts: (alerts || []).map((a: any) => ({
        createdAt: a.created_at,
        metricId: a.metric_id,
        severity: a.severity,
        score: a.score,
        aiSummary: a.ai_summary,
        resolvedAt: a.resolved_at,
      })),
    }

    const safeName = warehouse.name.replace(/\s+/g, '_')
    const dateSlug = new Date().toISOString().split('T')[0]

    if (format === 'csv') {
      const csvData = convertToCSV(exportData)
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="LogiAI_Report_${safeName}_${dateSlug}.csv"`
      )
      return res.send(csvData)
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="LogiAI_Report_${safeName}_${dateSlug}.json"`
    )
    res.json(exportData)
  } catch (error) {
    console.error('Export error:', error)
    res.status(500).json({ error: 'Failed to export data' })
  }
})

// GET /api/reports/download/:warehouseId - Generate polished LogiAI PDF report
router.get('/download/:warehouseId', async (req: Request, res: Response) => {
  try {
    const { warehouseId } = req.params
    const days = Number(req.query.days) || 7
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    const [{ data: warehouse, error: whError }, { data: snapshots }, { data: alerts }] =
      await Promise.all([
        supabase.from('warehouses').select('*').eq('id', warehouseId).single(),
        supabase
          .from('metric_snapshots')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .gte('timestamp', startDate)
          .order('timestamp', { ascending: false }),
        supabase
          .from('alerts')
          .select('*')
          .eq('warehouse_id', warehouseId)
          .is('resolved_at', null)
          .order('created_at', { ascending: false })
          .limit(20),
      ])

    if (whError || !warehouse) {
      return res.status(404).json({ error: 'Warehouse not found' })
    }

    const latestSnap = snapshots?.[0]
    const tree = latestSnap?.metric_tree || {}
    const activeAlerts = alerts || []
    const poiScore = Number(tree?.poi?.score ?? latestSnap?.root_score ?? 0)
    const poiStatus = tree?.poi?.status ?? latestSnap?.root_status ?? 'healthy'

    const aiSummary = `Executive Summary: ${warehouse.name} (${warehouse.zone} Zone, ${warehouse.city}) is currently operating with a ${poiStatus.toUpperCase()} status and an overall Perfect Order Index (POI) of ${poiScore.toFixed(1)}%. There ${activeAlerts.length === 1 ? 'is' : 'are'} currently ${activeAlerts.length} active alert${activeAlerts.length === 1 ? '' : 's'}. ${
      poiScore < 90
        ? 'Immediate investigation of warning/critical bottlenecks is recommended to restore target SLA performance.'
        : 'All core fulfillment pipelines are operating within healthy thresholds.'
    }`

    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true })
    const safeName = warehouse.name.replace(/\s+/g, '_')
    const dateSlug = new Date().toISOString().split('T')[0]

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="LogiAI_Report_${safeName}_${dateSlug}.pdf"`
    )

    doc.on('error', (err) => {
      console.error('PDF stream error:', err)
      if (!res.headersSent) {
        res.status(500).json({ error: 'PDF generation stream failed' })
      }
    })

    doc.pipe(res)

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > 770) {
        doc.addPage()
      }
    }

    // ── Header ──
    doc.font('Helvetica-Bold').fontSize(24).fillColor('#4F46E5').text('LogiAI', { align: 'center' })
    doc.font('Helvetica').fontSize(10).fillColor('#64748B').text('Supply Chain Intelligence Platform', { align: 'center' })
    doc.moveDown(0.5)
    doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(1).strokeColor('#E2E8F0').stroke()
    doc.moveDown(0.8)

    // ── Warehouse Metadata ──
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#0F172A').text('Warehouse Performance Report')
    doc.moveDown(0.4)

    const metaY = doc.y
    doc.font('Helvetica').fontSize(10).fillColor('#475569')
    doc.text(`Warehouse: ${warehouse.name}`, 50, metaY)
    doc.text(`Zone: ${warehouse.zone}`, 260, metaY)
    doc.text(`City: ${warehouse.city}`, 410, metaY)
    doc.text(`Period: Last ${days} days`, 50, metaY + 16)
    doc.text(`Generated: ${new Date().toLocaleString()}`, 260, metaY + 16)
    doc.y = metaY + 42

    // ── KPI Summary Cards ──
    const kpiCards = [
      { label: 'Perfect Order (POI)', value: `${poiScore.toFixed(1)}%`, status: poiStatus },
      { label: 'On-Time Delivery', value: `${Number(tree?.otd?.score ?? 0).toFixed(1)}%`, status: tree?.otd?.status ?? 'healthy' },
      { label: 'Whse Processing', value: `${Number(tree?.wpt?.score ?? 0).toFixed(1)}%`, status: tree?.wpt?.status ?? 'healthy' },
      { label: 'Damage Free Rate', value: `${Number(tree?.dfr?.score ?? 0).toFixed(1)}%`, status: tree?.dfr?.status ?? 'healthy' },
    ]

    const cardWidth = 115
    const cardGap = 11.6
    const cardY = doc.y
    kpiCards.forEach((card, idx) => {
      const x = 50 + idx * (cardWidth + cardGap)
      const bg = card.status === 'healthy' ? '#F0FDF4' : card.status === 'warn' ? '#FFFBEB' : '#FEF2F2'
      const border = card.status === 'healthy' ? '#86EFAC' : card.status === 'warn' ? '#FCD34D' : '#FCA5A5'
      const valColor = card.status === 'healthy' ? '#15803D' : card.status === 'warn' ? '#B45309' : '#B91C1C'

      doc.roundedRect(x, cardY, cardWidth, 52, 6).fillAndStroke(bg, border)
      doc.font('Helvetica').fontSize(8).fillColor('#475569').text(card.label, x + 8, cardY + 10, { width: cardWidth - 16 })
      doc.font('Helvetica-Bold').fontSize(15).fillColor(valColor).text(card.value, x + 8, cardY + 25, { width: cardWidth - 16 })
    })
    doc.y = cardY + 68

    // ── AI Executive Summary ──
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#4F46E5').text('AI Executive Summary', 50)
    doc.moveDown(0.3)
    doc.font('Helvetica').fontSize(10).fillColor('#334155').text(aiSummary, 50, doc.y, { width: 495, lineGap: 2 })
    doc.moveDown(1)

    // ── Root Cause Analysis ──
    const criticalEntries = Object.entries(tree).filter(
      ([key, m]: [string, any]) =>
        key in METRIC_NAMES && m && typeof m === 'object' && (m.status === 'critical' || Number(m.score) < 60)
    )

    if (criticalEntries.length > 0) {
      ensureSpace(90)
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#DC2626').text('Root Cause Analysis', 50)
      doc.moveDown(0.4)

      for (const [key, m] of criticalEntries as [string, any][]) {
        ensureSpace(45)
        const metricLabel = m.name || METRIC_NAMES[key] || key.toUpperCase()
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor('#DC2626')
          .text(`• ${metricLabel} (${Number(m.score ?? 0).toFixed(1)}%)`, 50)

        if (m.errorCode || m.affectedZone) {
          doc
            .font('Helvetica')
            .fontSize(9)
            .fillColor('#334155')
            .text(`   Diagnosis: Error ${m.errorCode || 'N/A'} | Affected Zone: ${m.affectedZone || 'General'}`, 50)
        } else {
          const relatedAlert = activeAlerts.find((a: any) => a.metric_id === key)
          if (relatedAlert?.ai_summary) {
            doc.font('Helvetica').fontSize(9).fillColor('#334155').text(`   Insight: ${relatedAlert.ai_summary}`, 50, doc.y, { width: 485 })
          }
        }
        doc.moveDown(0.4)
      }
      doc.moveDown(0.6)
    }

    // ── Metric Relationship Tree ──
    ensureSpace(300)
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#4F46E5').text('Metric Relationship Tree', 50)
    doc.moveDown(0.6)

    const nodeW = 96
    const nodeH = 44

    const drawNode = (label: string, score: number, status: string, x: number, y: number) => {
      const bg = status === 'healthy' ? '#DCFCE7' : status === 'warn' ? '#FEF3C7' : '#FEE2E2'
      const border = status === 'healthy' ? '#16A34A' : status === 'warn' ? '#D97706' : '#DC2626'

      doc.roundedRect(x, y, nodeW, nodeH, 5).fillAndStroke(bg, border)
      doc.font('Helvetica').fontSize(7.5).fillColor('#1E293B').text(label, x + 4, y + 7, { width: nodeW - 8, align: 'center' })
      doc.font('Helvetica-Bold').fontSize(11).fillColor(border).text(`${Number(score || 0).toFixed(1)}%`, x + 4, y + 22, { width: nodeW - 8, align: 'center' })
    }

    const drawLink = (x1: number, y1: number, x2: number, y2: number) => {
      doc
        .lineWidth(1)
        .strokeColor('#94A3B8')
        .moveTo(x1 + nodeW / 2, y1 + nodeH)
        .lineTo(x2 + nodeW / 2, y2)
        .stroke()
    }

    const rootY = doc.y
    const level2Y = rootY + 68
    const level3Y = level2Y + 68
    const level4Y = level3Y + 68

    const rootX = 250
    const otdX = 110
    const oaX = 250
    const dfrX = 390
    const wptX = 55
    const ttX = 185
    const pickX = 50
    const packX = 165
    const labelX = 280

    drawLink(rootX, rootY, otdX, level2Y)
    drawLink(rootX, rootY, oaX, level2Y)
    drawLink(rootX, rootY, dfrX, level2Y)
    drawLink(otdX, level2Y, wptX, level3Y)
    drawLink(otdX, level2Y, ttX, level3Y)
    drawLink(wptX, level3Y, pickX, level4Y)
    drawLink(wptX, level3Y, packX, level4Y)
    drawLink(wptX, level3Y, labelX, level4Y)

    drawNode('Perfect Order Index', tree.poi?.score ?? poiScore, tree.poi?.status ?? poiStatus, rootX, rootY)
    drawNode('On-Time Delivery', tree.otd?.score ?? 0, tree.otd?.status ?? 'healthy', otdX, level2Y)
    drawNode('Order Accuracy', tree.oa?.score ?? 0, tree.oa?.status ?? 'healthy', oaX, level2Y)
    drawNode('Damage Free Rate', tree.dfr?.score ?? 0, tree.dfr?.status ?? 'healthy', dfrX, level2Y)
    drawNode('Whse Processing', tree.wpt?.score ?? 0, tree.wpt?.status ?? 'healthy', wptX, level3Y)
    drawNode('Transit Time', tree.tt?.score ?? 0, tree.tt?.status ?? 'healthy', ttX, level3Y)
    drawNode('Picking Time', tree.pick?.score ?? 0, tree.pick?.status ?? 'healthy', pickX, level4Y)
    drawNode('Packing Speed', tree.pack?.score ?? 0, tree.pack?.status ?? 'healthy', packX, level4Y)
    drawNode('Label Generation', tree.label?.score ?? 0, tree.label?.status ?? 'healthy', labelX, level4Y)

    doc.y = level4Y + nodeH + 20

    // ── Metrics Table ──
    ensureSpace(210)
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#4F46E5').text('Metric Scores Breakdown', 50)
    doc.moveDown(0.5)

    const tableTop = doc.y
    const col1 = 50
    const col2 = 290
    const col3 = 390
    const col4 = 475

    doc.rect(col1, tableTop, 495, 22).fill('#4F46E5')
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF')
    doc.text('METRIC', col1 + 10, tableTop + 6, { width: 220 })
    doc.text('SCORE', col2 + 10, tableTop + 6, { width: 80 })
    doc.text('STATUS', col3 + 10, tableTop + 6, { width: 70 })
    doc.text('WEIGHT', col4 + 10, tableTop + 6, { width: 60 })

    let rowY = tableTop + 22
    Object.keys(METRIC_NAMES).forEach((key, idx) => {
      const m = tree[key]
      if (!m || typeof m !== 'object') return

      const bgColor = idx % 2 === 0 ? '#F8FAFC' : '#FFFFFF'
      doc.rect(col1, rowY, 495, 20).fill(bgColor)

      const score = Number(m.score ?? 0)
      const status = m.status || (score >= 80 ? 'healthy' : score >= 60 ? 'warn' : 'critical')
      const scoreColor = status === 'healthy' ? '#16A34A' : status === 'warn' ? '#D97706' : '#DC2626'
      const statusLabel = status === 'healthy' ? 'Healthy' : status === 'warn' ? 'Warning' : 'Critical'

      doc.font('Helvetica').fontSize(9).fillColor('#1E293B').text(METRIC_NAMES[key], col1 + 10, rowY + 5, { width: 220 })
      doc.font('Helvetica-Bold').fillColor(scoreColor).text(`${score.toFixed(1)}%`, col2 + 10, rowY + 5, { width: 80 })
      doc.font('Helvetica').fillColor(scoreColor).text(statusLabel, col3 + 10, rowY + 5, { width: 70 })
      doc.fillColor('#64748B').text(m.impactWeight ? `${Math.round(m.impactWeight * 100)}%` : '100%', col4 + 10, rowY + 5, { width: 60 })

      rowY += 20
    })

    doc.y = rowY + 18

    // ── Active Alerts ──
    ensureSpace(80)
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#4F46E5').text(`Active Alerts (${activeAlerts.length})`, 50)
    doc.moveDown(0.5)

    if (activeAlerts.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor('#16A34A').text('No active alerts — all systems operating normally.', 50)
    } else {
      for (const alert of activeAlerts.slice(0, 12)) {
        ensureSpace(40)
        const badge = alert.severity === 'critical' ? '[CRITICAL]' : '[WARNING]'
        const color = alert.severity === 'critical' ? '#DC2626' : '#D97706'

        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor(color)
          .text(`${badge} ${String(alert.metric_id || 'UNKNOWN').toUpperCase()}`, 50, doc.y, { continued: true })
        doc
          .font('Helvetica')
          .fillColor('#1E293B')
          .text(` — Score: ${Number(alert.score ?? 0).toFixed(1)}%`)

        if (alert.ai_summary) {
          doc.font('Helvetica').fontSize(9).fillColor('#475569').text(alert.ai_summary, 60, doc.y, { width: 485 })
        }
        doc.moveDown(0.5)
      }
    }

    // ── Footer ──
    ensureSpace(40)
    doc.moveDown(1)
    doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(1).strokeColor('#E2E8F0').stroke()
    doc.moveDown(0.4)
    doc.font('Helvetica').fontSize(8).fillColor('#94A3B8').text('Generated by LogiAI — Supply Chain Intelligence Platform', 50, doc.y, { align: 'center', width: 495 })

    doc.end()
  } catch (error) {
    console.error('PDF report generation error:', error)
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to generate PDF report' })
    }
  }
})

export default router
