import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';

export function StatusText({ status }: { status: string }) {
  const s = status.toLowerCase();

  if (
    s.includes('out of stock') ||
    s.includes('rejected') ||
    s.includes('high') ||
    s.includes('critical') ||
    s.includes('no suitable')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
        {status}
      </span>
    );
  }

  if (
    s.includes('low stock') ||
    s.includes('warning') ||
    s.includes('pending') ||
    s.includes('medium') ||
    s.includes('draft')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        {status}
      </span>
    );
  }

  if (s.includes('excess')) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 whitespace-nowrap">
        <Info className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
        {status}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
      {status}
    </span>
  );
}
