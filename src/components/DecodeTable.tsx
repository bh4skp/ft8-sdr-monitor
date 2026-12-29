import React, { useEffect, useRef, useState } from 'react';
import type { DecoderStatus, Ft8DecodeRecord } from '../../electron/shared-types';

interface DecodeTableProps {
  records: Ft8DecodeRecord[];
  decoderStatus: DecoderStatus | null;
  onClear: () => void;
}

export const DecodeTable: React.FC<DecodeTableProps> = ({ records, decoderStatus, onClear }) => {
  const [autoScroll, setAutoScroll] = useState(true);
  const [cqOnly, setCqOnly] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const visibleRecords = cqOnly ? records.filter((r) => r.isCq) : records;
  const cqCount = records.reduce((acc, r) => acc + (r.isCq ? 1 : 0), 0);

  useEffect(() => {
    if (!autoScroll || !containerRef.current) return;
    containerRef.current.scrollTop = containerRef.current.scrollHeight;
  }, [visibleRecords.length, autoScroll]);

  return (
    <>
      <div className="decode-header">
        <div className="decode-title">
          <span>FT8 实时解码</span>
          <span className="badge">{records.length} 条</span>
          <span className="badge badge-cq">CQ {cqCount}</span>
        </div>

        <div className="decode-actions">
          <button
            type="button"
            className={`band-btn ${cqOnly ? 'active' : ''}`}
            onClick={() => setCqOnly((v) => !v)}
          >
            仅看 CQ
          </button>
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

      <div className="decode-table-wrap" ref={containerRef}>
        {visibleRecords.length === 0 ? (
          <div className="empty-state">
            <div>等待下一个 UTC 15 秒周期解码...</div>
            <div>
              提示：请确保左侧 SDR 网页已点击启动音频（顶部 AF 电平表有波动），并处于 FT8 频率与 USB 模式。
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
              </tr>
            </thead>
            <tbody>
              {visibleRecords.map((rec) => (
                <tr key={rec.id} className={rec.isCq ? 'row-cq' : undefined}>
                  <td className="col-utc">{rec.utc}</td>
                  <td className="col-db">{rec.db >= 0 ? `+${rec.db}` : rec.db}</td>
                  <td className="col-dt">{rec.dt.toFixed(1)}</td>
                  <td className="col-freq">{rec.freq}</td>
                  <td className="col-msg">{rec.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};
