import { jsPDF } from 'jspdf';
import type { ClientQuestion, DraftBrief } from '../types/brief';

function sanitizeFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'project-brief';
}

export function exportClientBriefPdf(brief: DraftBrief, questions: ClientQuestion[]): string {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  // Header band
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(194, 65, 12); // muted orange accent
  doc.text('BRIEFREADY · CLIENT SCOPE SUMMARY', margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(113, 113, 122);
  const dateLabel = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc.text(dateLabel, pageWidth - margin, y, { align: 'right' });

  y += 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(24, 24, 27);
  const titleText =
    brief.core_deliverable && brief.core_deliverable !== 'To be confirmed'
      ? brief.core_deliverable
      : 'Project Scope Review';
  doc.text(titleText, margin, y);

  if (brief.scope_label) {
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(113, 113, 122);
    doc.text(`Category: ${brief.scope_label}`, margin, y);
  }

  y += 14;
  doc.setDrawColor(228, 228, 231);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  // Summary
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(63, 63, 70);
  const summaryLines = doc.splitTextToSize(brief.summary, maxWidth) as string[];
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 15 + 16;

  // Scope Fields Table
  ensureSpace(40);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(24, 24, 27);
  doc.text('AGREED & OPEN SCOPE DETAILS', margin, y);
  y += 12;

  const fields =
    brief.scoped_fields && brief.scoped_fields.length > 0
      ? brief.scoped_fields
      : [
          { key: 'core_deliverable', label: 'Deliverable', value: brief.core_deliverable },
          { key: 'pages', label: 'Pages', value: brief.pages },
          { key: 'timeline', label: 'Timeline', value: brief.timeline },
          { key: 'budget', label: 'Budget', value: brief.budget },
          { key: 'content_owner', label: 'Content & Assets', value: brief.content_owner },
          { key: 'hosting_owner', label: 'Hosting & Domain', value: brief.hosting_owner },
          { key: 'definition_of_done', label: 'Definition of Done', value: brief.definition_of_done },
        ];

  for (const field of fields) {
    const valLines = doc.splitTextToSize(field.value || 'To be confirmed', maxWidth - 170) as string[];
    const rowHeight = Math.max(22, valLines.length * 14 + 8);
    ensureSpace(rowHeight);

    doc.setDrawColor(244, 244, 245);
    doc.line(margin, y, pageWidth - margin, y);
    y += 15;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(113, 113, 122);
    doc.text(field.label, margin, y);

    const isTbc = field.value === 'To be confirmed';
    doc.setFont('helvetica', isTbc ? 'bold' : 'normal');
    if (isTbc) {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(24, 24, 27);
    }
    doc.text(valLines, margin + 170, y);
    y += valLines.length * 14 - 2;
  }

  y += 18;

  // Deliverables Checklist
  if (brief.deliverables_checklist.length > 0) {
    ensureSpace(40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(24, 24, 27);
    doc.text('CONFIRMED DELIVERABLES CHECKLIST', margin, y);
    y += 16;

    for (const item of brief.deliverables_checklist) {
      const lines = doc.splitTextToSize(
        `[${item.checked ? 'x' : ' '}]  ${item.title}`,
        maxWidth,
      ) as string[];
      ensureSpace(lines.length * 14 + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(39, 39, 42);
      doc.text(lines, margin, y);
      y += lines.length * 14 + 4;
    }
    y += 12;
  }

  // Open Client Questions
  const openQuestions = questions.filter((q) => !q.resolved);
  if (openQuestions.length > 0) {
    ensureSpace(44);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(24, 24, 27);
    doc.text('QUESTIONS TO CONFIRM BEFORE KICKOFF', margin, y);
    y += 16;

    openQuestions.forEach((q, idx) => {
      const tag = q.priority.toUpperCase();
      const lines = doc.splitTextToSize(`${idx + 1}. [${tag}] ${q.question}`, maxWidth) as string[];
      ensureSpace(lines.length * 14 + 8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(39, 39, 42);
      doc.text(lines, margin, y);
      y += lines.length * 14 + 6;
    });
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(161, 161, 170);
    doc.text(
      'BriefReady · Every confirmed item is grounded to exact client wording.',
      margin,
      pageHeight - 28,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 28, { align: 'right' });
  }

  const filename = `briefready-${sanitizeFilename(titleText)}.pdf`;
  doc.save(filename);
  return filename;
}
