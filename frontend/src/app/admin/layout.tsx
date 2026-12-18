import { ReactNode } from 'react'

export const metadata = {
    title: 'Admin Portal - Supply Chain Metrics',
    description: 'Admin portal for entering warehouse metrics',
}

export default function AdminLayout({
    children,
}: {
    children: ReactNode
}) {
    return (
        <div className="min-h-screen bg-white">
            {children}
        </div>
    )
}
