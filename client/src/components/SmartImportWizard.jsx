import React, { useMemo, useState } from 'react';
import { api } from '../services/api.js';

const CATEGORIES = ['food', 'transport', 'shopping', 'housing', 'education', 'entertainment', 'health', 'utilities', 'income', 'other'];
const STEP_LABELS = ['1. Upload', '2. Map Columns', '3. Review & Duplicates', '4. Edit & Verify', '5. Confirm'];

const money = (value) => {
  if (value === '' || value == null || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value));
};

function confidenceBadge(conf) {
  if (conf == null) return null;
  const pct = Math.round(conf * 100);
  const bg = pct >= 75 ? '#e6f6ef' : pct >= 50 ? '#fef6e0' : '#fdecec';
  const color = pct >= 75 ? '#1d6b4c' : pct >= 50 ? '#8a5a00' : '#a93535';
  return (
    <span style={{ display: 'inline-block', padding: '2px 7px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: bg, color }}>
      {pct}% conf
    </span>
  );
}

export default function SmartImportWizard({ onImportComplete }) {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null);
  const [sourceKind, setSourceKind] = useState('csv'); // 'csv' | 'pdf' | 'ocr'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // CSV mapping state
  const [headers, setHeaders] = useState([]);
  const [sampleRows, setSampleRows] = useState([]);
  const [delimiter, setDelimiter] = useState(',');
  const [dateFormat, setDateFormat] = useState('');
  const [dateFormatAmbiguous, setDateFormatAmbiguous] = useState(false);
  const [mapping, setMapping] = useState({});
  const [mappingIssues, setMappingIssues] = useState([]);

  // OCR / PDF metadata
  const [extractionMeta, setExtractionMeta] = useState(null);
  const [showRawText, setShowRawText] = useState(false);

  // Extracted rows for review/edit
  const [rows, setRows] = useState([]);
  const [importResult, setImportResult] = useState(null);

  const inputStyle = { border: '1px solid var(--border)', borderRadius: 8, padding: '7px 10px', fontSize: 12, minWidth: 0, background: '#fff' };
  const btnPrimary = { border: 0, borderRadius: 9, padding: '10px 16px', background: '#4935c6', color: '#fff', fontWeight: 650, cursor: 'pointer', fontSize: 12 };
  const btnOutline = { border: '1px solid var(--border)', borderRadius: 9, padding: '9px 14px', background: '#fff', color: 'inherit', fontWeight: 600, cursor: 'pointer', fontSize: 12 };

  function resetWizard() {
    setStep(1);
    setFile(null);
    setSourceKind('csv');
    setError('');
    setHeaders([]);
    setSampleRows([]);
    setDelimiter(',');
    setDateFormat('');
    setDateFormatAmbiguous(false);
    setMapping({});
    setMappingIssues([]);
    setExtractionMeta(null);
    setShowRawText(false);
    setRows([]);
    setImportResult(null);
  }

  function hydrateReviewRows(rawRows) {
    return (rawRows || []).map((r, idx) => ({
      ...r,
      _id: `${r.rowNumber ?? idx + 1}-${idx}`,
      include: r.defaultInclude !== undefined ? r.defaultInclude : true,
      date: r.calendarDate || (typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : ''),
      description: r.description || '',
      amount: r.amount ?? '',
      type: r.type || 'expense',
      category: r.category || 'other',
      reference: r.reference || '',
    }));
  }

  async function handleFileSelect(selectedFile) {
    if (!selectedFile) return;
    setError('');
    setImportResult(null);
    const name = selectedFile.name.toLowerCase();
    const isCsv = name.endsWith('.csv') || selectedFile.type === 'text/csv';
    const isDoc = /\.(pdf|jpg|jpeg|png|webp)$/i.test(name);

    if (!isCsv && !isDoc) {
      setError('Unsupported file type. Upload a CSV, PDF, JPG, PNG, or WebP file.');
      return;
    }
    const maxBytes = isCsv ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (selectedFile.size > maxBytes) {
      setError(`File is too large. Maximum size is ${isCsv ? '5 MB' : '10 MB'}.`);
      return;
    }

    setFile(selectedFile);
    setBusy(true);
    try {
      if (isCsv) {
        setSourceKind('csv');
        const preview = await api.previewCsv(selectedFile);
        setHeaders(preview.headers || []);
        setSampleRows(preview.sampleRows || []);
        setDelimiter(preview.delimiter || ',');
        setDateFormat(preview.suggestedDateFormat || '');
        setDateFormatAmbiguous(Boolean(preview.dateFormatAmbiguous));
        setMapping(preview.detectedMapping || {});
        setMappingIssues(preview.mappingIssues || []);
        setRows(hydrateReviewRows(preview.rows));
        setExtractionMeta(null);
        setStep(2);
      } else {
        const extracted = await api.extractDocument(selectedFile);
        setSourceKind(extracted.source || (name.endsWith('.pdf') ? 'pdf' : 'ocr'));
        setExtractionMeta({
          method: extracted.extractionMethod,
          confidence: extracted.ocrConfidence,
          ocrPagesProcessed: extracted.ocrPagesProcessed,
          ocrPageLimit: extracted.ocrPageLimit,
          rawTextPreview: extracted.rawTextPreview,
          isDraft: true,
        });
        setRows(hydrateReviewRows(extracted.rows));
        setStep(3);
      }
    } catch (err) {
      setError(err.message || 'Could not process the uploaded file.');
    } finally {
      setBusy(false);
    }
  }

  async function applyMappingAndPreview() {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const preview = await api.previewCsv(file, { mapping, dateFormat: dateFormat || undefined, delimiter });
      setHeaders(preview.headers || []);
      setSampleRows(preview.sampleRows || []);
      setMapping(preview.detectedMapping || mapping);
      setMappingIssues(preview.mappingIssues || []);
      setDateFormatAmbiguous(Boolean(preview.dateFormatAmbiguous));
      setRows(hydrateReviewRows(preview.rows));
      if (preview.mappingIssues && preview.mappingIssues.length > 0) {
        setError(preview.mappingIssues[0].message);
      } else {
        setStep(3);
      }
    } catch (err) {
      setError(err.message || 'Failed to apply column mapping.');
    } finally {
      setBusy(false);
    }
  }

  function updateRow(rowId, patch) {
    setRows((current) => current.map((row) => (row._id === rowId ? { ...row, ...patch } : row)));
  }

  const summary = useMemo(() => {
    const included = rows.filter((r) => r.include);
    const exactDups = rows.filter((r) => r.duplicateStatus === 'exact_match').length;
    const potentialDups = rows.filter((r) => r.duplicateStatus === 'potential_duplicate').length;
    const skippedDups = rows.filter((r) => !r.include && r.duplicateStatus !== 'none').length;
    const invalidIncluded = included.filter((r) => !r.description?.trim() || !r.date || !(Number(r.amount) > 0)).length;
    return {
      total: rows.length,
      includedCount: included.length,
      exactDups,
      potentialDups,
      skippedDups,
      invalidIncluded,
    };
  }, [rows]);

  async function handleConfirmImport() {
    const confirmedItems = rows.filter((r) => r.include);
    if (confirmedItems.length === 0) {
      setError('Select at least one transaction to import.');
      return;
    }
    if (summary.invalidIncluded > 0) {
      setError(`${summary.invalidIncluded} selected row(s) are missing a valid date, description, or amount > 0. Please fix or uncheck them.`);
      setStep(4);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const result = await api.confirmImport({
        source: sourceKind,
        originalFilename: file?.name || `import.${sourceKind}`,
        dateFormat: dateFormat || undefined,
        items: confirmedItems.map((r) => ({
          rowNumber: r.rowNumber,
          date: r.date,
          rawDate: r.rawDate,
          description: r.description.trim(),
          amount: Number(r.amount),
          type: r.type,
          category: r.category.trim().toLowerCase() || 'other',
          reference: r.reference?.trim() || '',
        })),
      });
      setImportResult(result);
      setStep(5);
      if (typeof onImportComplete === 'function') {
        await onImportComplete(result);
      }
    } catch (err) {
      setError(err.message || 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {/* Stepper Header */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        {STEP_LABELS.map((label, idx) => {
          const num = idx + 1;
          const active = step === num;
          const completed = step > num;
          const disabled = (num === 2 && sourceKind !== 'csv') || (num > 2 && !file) || (step === 5 && num < 5);
          return (
            <button
              key={label}
              type="button"
              disabled={disabled || busy}
              onClick={() => !disabled && setStep(num)}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: active ? 700 : 500,
                border: active ? '1px solid #4935c6' : '1px solid var(--border)',
                background: active ? '#4935c6' : completed ? '#ede9fe' : '#fff',
                color: active ? '#fff' : completed ? '#4935c6' : 'var(--muted)',
                cursor: disabled ? 'default' : 'pointer',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" style={{ margin: '0 0 14px', padding: '10px 12px', borderRadius: 8, background: '#fdecec', color: '#a93535', fontSize: 12 }}>
          {error}
        </p>
      )}

      {/* STEP 1: UPLOAD */}
      {step === 1 && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileSelect(e.dataTransfer.files?.[0]);
          }}
          style={{
            border: '2px dashed var(--border)',
            borderRadius: 12,
            padding: '28px 20px',
            textAlign: 'center',
            background: '#faf9ff',
          }}
        >
          <p style={{ margin: '0 0 8px', fontWeight: 650, fontSize: 14 }}>
            Upload a bank statement or receipt
          </p>
          <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--muted)' }}>
            Supports <b>CSV</b> (single Amount or Debit/Credit columns, up to 5 MB), <b>PDF</b> statements/invoices, or <b>Receipt images</b> (JPG, PNG, WebP up to 10 MB via local OCR).
          </p>
          <input
            type="file"
            className="smart-file-input"
            aria-label="Upload statement or receipt"
            accept=".csv,text/csv,.pdf,application/pdf,image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => handleFileSelect(e.target.files?.[0])}
          />
          {busy && <p style={{ marginTop: 12, fontSize: 12, color: '#4935c6' }}>Analyzing file and running extraction…</p>}
        </div>
      )}

      {/* STEP 2: MAP COLUMNS (CSV) */}
      {step === 2 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <b style={{ fontSize: 13 }}>Map CSV Columns</b>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                File: <code>{file?.name}</code> · {rows.length} rows detected
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12 }}>
                Delimiter:{' '}
                <select style={inputStyle} value={delimiter} onChange={(e) => setDelimiter(e.target.value)}>
                  <option value=",">Comma (,)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value={'\t'}>Tab</option>
                  <option value="|">Pipe (|)</option>
                </select>
              </label>
              <label style={{ fontSize: 12 }}>
                Date format:{' '}
                <select style={inputStyle} value={dateFormat} onChange={(e) => setDateFormat(e.target.value)}>
                  <option value="">Auto (ISO / 10 Dec)</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                  <option value="MM-DD-YYYY">MM-DD-YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                </select>
              </label>
            </div>
          </div>

          {dateFormatAmbiguous && !dateFormat && (
            <div role="alert" style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#fef6e0', color: '#8a5a00', fontSize: 12 }}>
              One or more dates can be read as either day/month or month/day. Choose the statement’s date format before reviewing or importing.
            </div>
          )}

          {mappingIssues.length > 0 && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#fef6e0', color: '#8a5a00', fontSize: 12 }}>
              {mappingIssues.map((issue, idx) => <div key={idx}>{issue.message}</div>)}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
            {[
              { key: 'date', label: 'Date *' },
              { key: 'description', label: 'Narration / Description *' },
              { key: 'debit', label: 'Debit (Withdrawal)' },
              { key: 'credit', label: 'Credit (Deposit)' },
              { key: 'amount', label: 'Amount (if single column)' },
              { key: 'type', label: 'Type (if single column)' },
              { key: 'reference', label: 'Reference / UTR' },
              { key: 'category', label: 'Category (optional)' },
            ].map(({ key, label }) => (
              <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ fontWeight: 600 }}>{label}</span>
                <select
                  style={inputStyle}
                  value={mapping[key] || ''}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [key]: e.target.value }))}
                >
                  <option value="">— Not mapped —</option>
                  {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>

          {sampleRows.length > 0 && (
            <div style={{ overflowX: 'auto', marginBottom: 14 }}>
              <table className="data-table" style={{ fontSize: 13 }}>
                <thead>
                  <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {sampleRows.slice(0, 3).map((r, i) => (
                    <tr key={i}>{headers.map((h) => <td key={h}>{String(r[h] ?? '')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" style={btnOutline} onClick={resetWizard} disabled={busy}>Start over</button>
            <button type="button" style={btnPrimary} onClick={applyMappingAndPreview} disabled={busy}>
              {busy ? 'Extracting…' : 'Apply Mapping & Review'}
            </button>
          </div>
        </div>
      )}

      {/* STEP 3 & 4: REVIEW EXTRACTED TRANSACTIONS, DUPLICATES & EDIT */}
      {(step === 3 || step === 4) && (
        <div>
          {extractionMeta && (
            <div style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 10, background: '#f5f3ff', border: '1px solid #ddd6fe', fontSize: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <b>Unverified OCR / Document Draft</b> · Method: <code>{extractionMeta.method}</code> · {confidenceBadge(extractionMeta.confidence)}
                </div>
                <button type="button" className="text-link" onClick={() => setShowRawText((v) => !v)}>
                  {showRawText ? 'Hide raw text' : 'View raw extracted text'}
                </button>
              </div>
              <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>
                Verify the extracted merchant, amount, date, and transaction direction before saving.
              </p>
              {extractionMeta.method === 'pdf_ocr_fallback' && (
                <p style={{ margin: '6px 0 0', color: '#8a5a00' }}>
                  OCR processed {extractionMeta.ocrPagesProcessed} page(s), up to a maximum of {extractionMeta.ocrPageLimit}. Only the first {extractionMeta.ocrPageLimit} pages are included if the PDF is longer.
                </p>
              )}
              {showRawText && extractionMeta.rawTextPreview && (
                <pre style={{ marginTop: 8, padding: 8, background: '#fff', borderRadius: 6, fontSize: 12, maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                  {extractionMeta.rawTextPreview}
                </pre>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, fontSize: 12 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span><b>{summary.total}</b> extracted</span>
              <span style={{ color: '#1d6b4c' }}><b>{summary.includedCount}</b> selected to import</span>
              {summary.exactDups > 0 && <span style={{ color: '#a93535' }}><b>{summary.exactDups}</b> likely duplicate(s)</span>}
              {summary.potentialDups > 0 && <span style={{ color: '#8a5a00' }}><b>{summary.potentialDups}</b> potential duplicate(s)</span>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="text-link" onClick={() => setRows((r) => r.map((x) => ({ ...x, include: x.duplicateStatus !== 'exact_match' })))}>
                Select non-duplicates
              </button>
              <button type="button" className="text-link" onClick={() => setRows((r) => r.map((x) => ({ ...x, include: true })))}>
                Select all
              </button>
              <button type="button" className="text-link" onClick={() => setRows((r) => r.map((x) => ({ ...x, include: false })))}>
                Deselect all
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto', marginBottom: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Import</th>
                  <th>Date</th>
                  <th>Merchant / Description</th>
                  <th>Type</th>
                  <th>Amount (₹)</th>
                  <th>Category</th>
                  <th>Ref / UTR</th>
                  <th>Status & Confidence</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const rowBg = row.duplicateStatus === 'exact_match'
                    ? '#fff5f5'
                    : row.duplicateStatus === 'potential_duplicate'
                      ? '#fffbeb'
                      : 'transparent';
                  return (
                    <tr key={row._id} style={{ background: rowBg }}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Include row ${row.rowNumber}`}
                          checked={Boolean(row.include)}
                          onChange={(e) => updateRow(row._id, { include: e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="date"
                          aria-label={`Date for row ${row.rowNumber}`}
                          style={{ ...inputStyle, width: 130 }}
                          value={row.date || ''}
                          onChange={(e) => updateRow(row._id, { date: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label={`Description for row ${row.rowNumber}`}
                          style={{ ...inputStyle, width: 190 }}
                          maxLength={160}
                          value={row.description}
                          onChange={(e) => updateRow(row._id, { description: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Type for row ${row.rowNumber}`}
                          style={inputStyle}
                          value={row.type}
                          onChange={(e) => updateRow(row._id, { type: e.target.value })}
                        >
                          <option value="expense">Expense (Debit)</option>
                          <option value="income">Income (Credit)</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          aria-label={`Amount for row ${row.rowNumber}`}
                          style={{ ...inputStyle, width: 95 }}
                          value={row.amount}
                          onChange={(e) => updateRow(row._id, { amount: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={`Category for row ${row.rowNumber}`}
                          style={inputStyle}
                          value={row.category || 'other'}
                          onChange={(e) => updateRow(row._id, { category: e.target.value })}
                        >
                          {row.category && !CATEGORIES.includes(row.category) && (
                            <option value={row.category}>{row.category}</option>
                          )}
                          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label={`Reference for row ${row.rowNumber}`}
                          style={{ ...inputStyle, width: 110 }}
                          placeholder="UTR / Ref"
                          value={row.reference || ''}
                          onChange={(e) => updateRow(row._id, { reference: e.target.value })}
                        />
                      </td>
                      <td style={{ fontSize: 13, minWidth: 160 }}>
                        {confidenceBadge(row.confidence)}
                        {row.parseError && <div style={{ color: '#a93535', marginTop: 3 }}>{row.parseError}</div>}
                        {row.duplicateStatus === 'exact_match' && (
                          <div style={{ color: '#a93535', marginTop: 3 }}>
                            <b>Likely duplicate:</b> {row.duplicateReason}
                          </div>
                        )}
                        {row.duplicateStatus === 'potential_duplicate' && (
                          <div style={{ color: '#8a5a00', marginTop: 3 }}>
                            <b>Potential duplicate:</b> {row.duplicateReason}
                          </div>
                        )}
                        {row.duplicateMatches?.length > 0 && (
                          <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                            Existing: {row.duplicateMatches[0].date} · {row.duplicateMatches[0].description} · {money(row.duplicateMatches[0].amount)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {sourceKind === 'csv' && (
              <button type="button" style={btnOutline} onClick={() => setStep(2)} disabled={busy}>
                Back to Mapping
              </button>
            )}
            <button type="button" style={btnOutline} onClick={resetWizard} disabled={busy}>
              Cancel
            </button>
            {step === 3 && (
              <button type="button" style={btnOutline} onClick={() => setStep(4)} disabled={busy}>
                Verify & Edit Mode
              </button>
            )}
            <button
              type="button"
              style={btnPrimary}
              disabled={busy || summary.includedCount === 0}
              onClick={handleConfirmImport}
            >
              {busy ? 'Importing…' : `Confirm & Import ${summary.includedCount} Transaction${summary.includedCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: CONFIRMATION SUMMARY */}
      {step === 5 && importResult && (
        <div style={{ padding: '18px', borderRadius: 12, background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#166534' }}>Import Complete</h3>
          <p style={{ margin: '0 0 12px', fontSize: 13 }}>
            <b>{importResult.imported ?? 0}</b> imported · <b>{importResult.duplicates ?? 0}</b> duplicates skipped · <b>{importResult.failed ?? 0}</b> failed
          </p>
          {importResult.automaticRoundUps && !importResult.automaticRoundUps.unavailable && (
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#166534' }}>
              Automatic round-ups: {importResult.automaticRoundUps.allocated} allocated, {importResult.automaticRoundUps.skipped} skipped.
            </p>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" style={btnPrimary} onClick={resetWizard}>Import Another File</button>
            <a href="/app/transactions" style={{ ...btnOutline, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
              View in Expense Management
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
