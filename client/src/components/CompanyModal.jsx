import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Building2,
  Upload,
  AlertCircle,
  Globe,
  Coins
} from 'lucide-react';
import { CURRENCY_PRESETS } from '../utils/currency';
import { api } from '../utils/api';

export default function CompanyModal({
  isOpen,
  onClose,
  company = null,
  onSaved
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [currencyCode, setCurrencyCode] = useState('OMR');
  const [currencyDecimals, setCurrencyDecimals] = useState(3);
  const [logoUrl, setLogoUrl] = useState('');
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [dcRegion, setDcRegion] = useState('com');
  const [mockMode, setMockMode] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    if (company) {
      setName(company.name || '');
      setCode(company.code || '');
      setCurrencyCode(company.currency_code || 'OMR');
      setCurrencyDecimals(Number.isInteger(company.currency_decimals) ? company.currency_decimals : 3);
      setLogoUrl(company.logo_url || '');
      setLogoPreview(company.logo_url || '');
      setLogoFile(null);
      setDcRegion(company.zoho_dc_region || 'com');
      setMockMode(Boolean(company.zoho_mock_mode));
      setIsActive(company.is_active !== false);
    } else {
      setName('');
      setCode('');
      setCurrencyCode('OMR');
      setCurrencyDecimals(3);
      setLogoUrl('');
      setLogoPreview('');
      setLogoFile(null);
      setDcRegion('com');
      setMockMode(false);
      setIsActive(true);
    }
    setError('');
  }, [isOpen, company]);

  if (!isOpen) return null;

  const handleCurrencyPresetChange = (selectedCode) => {
    setCurrencyCode(selectedCode);
    const preset = CURRENCY_PRESETS.find((p) => p.code === selectedCode);
    if (preset) {
      setCurrencyDecimals(preset.decimals);
    }
  };

  // Resize uploaded image to a crisp <= 256x256 PNG Data URI so it persists reliably in Postgres & PDFs
  const resizeLogoToDataUri = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read selected image file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(String(reader.result || ''));
        img.onload = () => {
          try {
            const maxDim = 256;
            let w = img.naturalWidth || img.width || maxDim;
            let h = img.naturalHeight || img.height || maxDim;
            if (w > maxDim || h > maxDim) {
              const scale = Math.min(maxDim / w, maxDim / h);
              w = Math.max(1, Math.round(w * scale));
              h = Math.max(1, Math.round(h * scale));
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/png'));
          } catch {
            resolve(String(reader.result || ''));
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    try {
      const dataUri = await resizeLogoToDataUri(file);
      setLogoPreview(dataUri);
      setLogoUrl(dataUri);
    } catch {
      const objectUrl = URL.createObjectURL(file);
      setLogoPreview(objectUrl);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Company name is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      const generatedCode =
        code.trim().toUpperCase() ||
        name
          .trim()
          .replace(/[^a-zA-Z0-9\s]/g, '')
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 5) ||
        'CMP';

      const payload = {
        name: name.trim(),
        code: generatedCode,
        currency_code: currencyCode.trim().toUpperCase() || 'OMR',
        currency_decimals: parseInt(currencyDecimals, 10),
        logo_url: logoUrl.trim() || null,
        zoho_dc_region: dcRegion,
        zoho_mock_mode: mockMode,
        is_active: isActive
      };
      if (company?.id) payload.id = company.id;

      const res = await api.saveCompany(payload);
      if (!res.success || !res.company) {
        throw new Error(res.error || 'Could not save company');
      }

      let savedCompany = res.company;
      // Only upload raw multipart file if client-side data URI resize didn't already embed it
      if (logoFile && savedCompany.id && !String(logoUrl || '').startsWith('data:image/')) {
        const upRes = await api.uploadCompanyLogo(savedCompany.id, logoFile);
        if (upRes.success && upRes.company) {
          savedCompany = upRes.company;
        }
      }

      if (onSaved) await onSaved(savedCompany, !company);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save company');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-900 text-white">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                {company ? 'Edit Company Profile' : 'Add New Company'}
              </h2>
              <p className="text-[11px] text-slate-300">
                Each company gets its own isolated staff, expenses & Zoho Books connection
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Company Name & Short Code */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Company Legal Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Gulf Horizon Trading LLC"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Short Code
              </label>
              <input
                type="text"
                maxLength={8}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. GHT"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-mono font-bold uppercase focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Currency & Decimals */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Coins className="w-3.5 h-3.5 text-slate-400" />
                <span>Base Currency</span>
              </label>
              <select
                value={CURRENCY_PRESETS.some((p) => p.code === currencyCode) ? currencyCode : 'CUSTOM'}
                onChange={(e) => {
                  if (e.target.value !== 'CUSTOM') handleCurrencyPresetChange(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500"
              >
                {CURRENCY_PRESETS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Decimals
              </label>
              <select
                value={currencyDecimals}
                onChange={(e) => setCurrencyDecimals(parseInt(e.target.value, 10))}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-mono font-semibold"
              >
                <option value={2}>2 (e.g. 10.00)</option>
                <option value={3}>3 (e.g. 10.000)</option>
                <option value={0}>0 (whole)</option>
              </select>
            </div>
          </div>

          {/* Zoho Region */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              <span>Zoho Books Data Center</span>
            </label>
            <select
              value={dcRegion}
              onChange={(e) => setDcRegion(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500"
            >
              <option value="com">United States / Global (.com)</option>
              <option value="in">India (.in)</option>
              <option value="eu">Europe (.eu)</option>
              <option value="com.au">Australia (.com.au)</option>
              <option value="jp">Japan (.jp)</option>
              <option value="ca">Canada (.ca)</option>
            </select>
          </div>

          {/* Logo Upload / URL */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Company Logo (Navbar & PDF Statement Header)
            </label>
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                {logoPreview ? (
                  <img src={logoPreview} alt="Preview" className="w-full h-full object-contain p-1" />
                ) : (
                  <span className="font-mono font-bold text-xs text-slate-400">
                    {(code || name.slice(0, 2) || 'CO').toUpperCase()}
                  </span>
                )}
              </div>
              <div className="flex-1 space-y-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-500" />
                    <span>{logoFile ? 'Change Image' : 'Upload Logo'}</span>
                  </button>
                  {logoFile && (
                    <span className="text-[11px] font-mono text-slate-500 truncate max-w-[180px]">
                      {logoFile.name}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={logoUrl && logoUrl.startsWith('data:image/') ? '' : logoUrl}
                  onChange={(e) => {
                    setLogoFile(null);
                    setLogoUrl(e.target.value);
                    setLogoPreview(e.target.value);
                  }}
                  placeholder={logoUrl && logoUrl.startsWith('data:image/') ? 'Embedded logo ready — paste URL to replace' : 'Or paste logo URL (optional)'}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-700 text-[11px] font-mono"
                />
              </div>
            </div>
          </div>

          {/* Toggles */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <label className="flex items-center space-x-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={mockMode}
                onChange={(e) => setMockMode(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
              />
              <span className="text-xs font-semibold text-slate-700">
                Enable Zoho Sandbox / Simulation Mode (for testing without live Zoho Books)
              </span>
            </label>

            {company && (
              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-700">
                  Company Active (allow staff logins and exports)
                </span>
              </label>
            )}
          </div>

          <p className="text-[11px] text-slate-500 bg-blue-50/70 border border-blue-200 rounded-lg p-3">
            After saving, click <strong>Zoho Gateway</strong> on the company card to enter its Zoho Books Client ID, Client Secret, and connect OAuth 2.0.
          </p>

          <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : company ? 'Save Changes' : 'Create Company'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
