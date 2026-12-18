'use client'

import Link from 'next/link'
import Logo from '@/components/Logo'

export default function PortalSelectorPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-4xl">
        {/* Brand Header */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center justify-center gap-3.5 mb-4">
            <Logo size="lg" />
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-tight pb-0.5 bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 bg-clip-text text-transparent">
              LogiAI
            </h1>
          </div>
          <p className="text-slate-600 text-base sm:text-lg max-w-xl mx-auto">
            Supply Chain Intelligence Platform — select a portal to continue.
          </p>
        </div>

        {/* Portal Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* User Portal */}
          <Link
            href="/dashboard"
            className="group relative rounded-2xl bg-white border border-slate-200 p-8 shadow-sm hover:shadow-xl hover:border-indigo-300 transition-all duration-300 flex flex-col justify-between"
          >
            <div>
              <div className="h-12 w-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                </svg>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">User Portal</h2>
              <p className="text-slate-500 text-sm leading-relaxed mb-6">
                Monitor live warehouse KPIs, explore the interactive Metric Relationship Tree, chat with the AI Assistant, and download PDF &amp; CSV performance reports.
              </p>
            </div>
            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <span className="text-sm font-semibold text-indigo-600 group-hover:translate-x-1 transition-transform">
                Enter User Portal →
              </span>
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                Operations
              </span>
            </div>
          </Link>

          {/* Admin Portal */}
          <Link
            href="/admin"
            className="group relative rounded-2xl bg-white border border-slate-200 p-8 shadow-sm hover:shadow-xl hover:border-purple-300 transition-all duration-300 flex flex-col justify-between"
          >
            <div>
              <div className="h-12 w-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">Admin Portal</h2>
              <p className="text-slate-500 text-sm leading-relaxed mb-6">
                Configure warehouses and metric weights, run product SKU analysis, triage anomalies, inspect system logs, and check ML engine diagnostics.
              </p>
            </div>
            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <span className="text-sm font-semibold text-purple-600 group-hover:translate-x-1 transition-transform">
                Enter Admin Portal →
              </span>
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-purple-50 text-purple-700">
                Management
              </span>
            </div>
          </Link>
        </div>
      </div>
    </div>
  )
}
