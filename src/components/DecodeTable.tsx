import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DecoderStatus, Ft8DecodeRecord } from '../../electron/shared-types';
import {
  classifyFt8Decode,
  type AdifLogIndex,
  type Ft8MatchInfo,
} from '../utils/adif';

interface DecodeTableProps {
  records: Ft8DecodeRecord[];
  decoderStatus: DecoderStatus | null;
  adifIndex: AdifLogIndex | null;
  activeBand?: string | null;
  onImportAdif: (file: File) => void;
  onClearAdif: () => void;
  onClear: () => void;
}

interface EnrichedRecord {
  rec: Ft8DecodeRecord;
  match: Ft8MatchInfo;
}

function buildWildcardMatcher(rawQuery: string): ((rec: Ft8DecodeRecord, match: Ft8MatchInfo) => boolean) | null {
  const q = rawQuery.trim().toUpperCase();
  if (!q) return null;

  const hasWildcard = q.includes('*') || q.includes('?');
  if (!hasWildcard) {
    return (rec, match) => {
      if (match.call && match.call.toUpperCase().includes(q)) return true;
      if (rec.message.toUpperCase().includes(q)) return true;
      if (match.dxcc && match.dxcc.name.toUpperCase().includes(q)) return true;
      return false;
    };
  }

  const escaped = q
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  const tokenRe = new RegExp(`^${escaped}$`, 'i');

  return (rec, match) => {
    if (match.call && tokenRe.test(match.call)) return true;
    // Also test every whitespace token in the FT8 message (covers both caller & callee callsigns)
    const tokens = rec.message.trim().split(/\s+/);
    for (const tok of tokens) {
      const clean = tok.replace(/^<|>$/g, '');
      if (tokenRe.test(clean)) return true;
    }
    if (match.dxcc && tokenRe.test(match.dxcc.name)) return true;
    return false;
  };
}

export const DecodeTable: React.FC<DecodeTableProps> = ({
  records,
  decoderStatus,
  adifIndex,
  activeBand,
  onImportAdif,
  onClearAdif,
  onClear,
}) => {
  const [autoScroll, setAutoScroll] = useState(true);
  const [cqOnly, setCqOnly] = useState(false);
  const [newDxccOnly, setNewDxccOnly] = useState(false);
  const [callFilter, setCallFilter] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const enriched: EnrichedRecord[] = useMemo(() => {
    return records.map((rec) => ({
      rec,
      match: classifyFt8Decode(rec.message, rec.band || activeBand || undefined, adifIndex),
    }));
  }, [records, adifIndex, activeBand]);

  const filterMatcher = useMemo(() => buildWildcardMatcher(callFilter), [callFilter]);

  const visibleRecords = useMemo(() => {
    return enriched.filter(({ rec, match }) => {
      if (cqOnly && !rec.isCq) return false;
      if (newDxccOnly && match.highlight !== 'atno' && match.highlight !== 'new-dxcc-band') {
        return false;
      }
      if (filterMatcher && !filterMatcher(rec, match)) {
        return false;
      }
      return true;
    });
  }, [enriched, cqOnly, newDxccOnly, filterMatcher]);

  const cqCount = useMemo(() => records.reduce((acc, r) => acc + (r.isCq ? 1 : 0), 0), [records]);
  const atnoCount = useMemo(
    () => enriched.reduce((acc, e) => acc + (e.match.highlight === 'atno' ? 1 : 0), 0),
    [enriched]
  );

  useEffect(() => {
    if (!autoScroll || !containerRef.current) return;
    containerRef.current.scrollTop = containerRef.current.scrollHeight;
  }, [visibleRecords.length, autoScroll]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportAdif(file);
    }
    e.target.value = '';
  };

  const getRowClass = (rec: Ft8DecodeRecord, match: Ft8MatchInfo): string | undefined => {
    if (match.highlight === 'atno') return 'row-atno';
    if (match.highlight === 'new-dxcc-band') return 'row-new-dxcc-band';
    if (match.highlight === 'new-grid') return 'row-new-grid';
    if (match.highlight === 'b4') return 'row-b4';
    if (rec.isCq) return 'row-cq';
    return undefined;
  };

  return (
    <>
      <div className="decode-header">
        <div className="decode-title">
          <span>FT8 实时解码</span>
          <span className="badge">{records.length} 条</span>
          <span className="badge badge-cq">CQ {cqCount}</span>
          {adifIndex && (
            <span className="badge badge-atno" title="基于已导入 ADIF 识别的全新 DXCC (ATNO)">
              ATNO {atnoCount}
            </span>
          )}
        </div>

        <div className="decode-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".adi,.adif,.ADI,.ADIF,.txt"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          {adifIndex ? (
            <span
              className="adif-pill"
              title={`已导入日志: ${adifIndex.fileName}\nQSO: ${adifIndex.qsoCount} · 呼号: ${adifIndex.workedCalls.size} · DXCC: ${adifIndex.workedDxcc.size} · 网格: ${adifIndex.workedGrids.size}`}
            >
              <button
                type="button"
                className="adif-pill-btn"
                onClick={() => fileInputRef.current?.click()}
                title="点击更换 ADIF 日志文件"
              >
                ADIF: {adifIndex.workedDxcc.size} DXCC / {adifIndex.qsoCount}
              </button>
              <button
                type="button"
                className="adif-pill-clear"
                onClick={onClearAdif}
                title="移除已导入的 ADIF 日志"
              >
                ×
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="band-btn"
              onClick={() => fileInputRef.current?.click()}
              title="导入 WSJT-X / LoTW / QRZ 导出的 .adi / .adif 日志，自动高亮 ATNO、新波段 DXCC、新网格与 B4"
            >
              导入 ADIF
            </button>
          )}

          <button
            type="button"
            className={`band-btn ${cqOnly ? 'active' : ''}`}
            onClick={() => setCqOnly((v) => !v)}
          >
            仅看 CQ
          </button>

          {adifIndex && (
            <button
              type="button"
              className={`band-btn ${newDxccOnly ? 'active-atno' : ''}`}
              onClick={() => setNewDxccOnly((v) => !v)}
              title="仅显示 ATNO（从未通联过的 DXCC）与当前波段新 DXCC"
            >
              仅看 ATNO
            </button>
          )}

          <button
            type="button"
            className={`band-btn ${autoScroll ? 'active' : ''}`}
            onClick={() => setAutoScroll((v) => !v)}
          >
            自动滚动
          </button>
          <button type="button" className="band-btn" onClick={onClear}>
            清空
          </button>
        </div>
      </div>

      {decoderStatus?.lastError && (
        <div className="error-banner">{decoderStatus.lastError}</div>
      )}

      <div className="decode-filter-bar">
        <input
          className="input decode-filter-input"
          type="text"
          value={callFilter}
          onChange={(e) => setCallFilter(e.target.value)}
          placeholder="呼号 / DXCC 筛选（支持通配符 * ?，例如 JA*、BH4*、*SKP、B?4*）"
        />
        {callFilter && (
          <>
            <span className="filter-count">
              匹配 {visibleRecords.length} / {records.length}
            </span>
            <button
              type="button"
              className="band-btn"
              onClick={() => setCallFilter('')}
              title="清除呼号筛选"
            >
              清除
            </button>
          </>
        )}
      </div>

      <div className="decode-table-wrap" ref={containerRef}>
        {visibleRecords.length === 0 ? (
          <div className="empty-state">
            <div>
              {records.length === 0
                ? '等待下一个 UTC 15 秒周期解码...'
                : '当前筛选条件下暂无匹配记录'}
            </div>
            <div>
              提示：请确保左侧 SDR 网页已点击启动音频（顶部 AF 电平表有波动），并处于 FT8 频率与 USB 模式。
              {!adifIndex && ' 可点击右上角「导入 ADIF」启用 ATNO / 新 DXCC / 新网格高亮。'}
            </div>
          </div>
        ) : (
          <table className="decode-table">
            <thead>
              <tr>
                <th>UTC</th>
                <th style={{ textAlign: 'right' }}>dB</th>
                <th style={{ textAlign: 'right' }}>DT</th>
                <th style={{ textAlign: 'right' }}>Freq</th>
                <th>Message</th>
                <th>DXCC</th>
              </tr>
            </thead>
            <tbody>
              {visibleRecords.map(({ rec, match }) => (
                <tr key={rec.id} className={getRowClass(rec, match)}>
                  <td className="col-utc">{rec.utc}</td>
                  <td className="col-db">{rec.db >= 0 ? `+${rec.db}` : rec.db}</td>
                  <td className="col-dt">{rec.dt.toFixed(1)}</td>
                  <td className="col-freq">{rec.freq}</td>
                  <td className="col-msg">
                    <span>{rec.message}</span>
                    {match.badge && (
                      <span className={`tag-pill tag-${match.highlight}`}>{match.badge}</span>
                    )}
                  </td>
                  <td className="col-dxcc">{match.dxcc?.name || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};
