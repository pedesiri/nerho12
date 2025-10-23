
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useState, useEffect, useRef, useMemo, useContext, createContext } from 'react';
import ReactDOM from 'react-dom/client';
// Fix: Add GenerateContentResponse to import to correctly type the API response.
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";

declare var feather: any;
declare var Chart: any;
declare var marked: any;


// --- HELPERS ---
const formatDate = (isoString) => new Date(isoString).toLocaleString();
const daysAgo = (days) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toISOString();
};
const formatNaira = (amount) => {
    if (typeof amount !== 'number') return `₦0.00`;
    return `₦${amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Calculates the commission rate based on the referrer type and product category.
 * @param referrerType - The type of referrer ('customer', 'agent', or 'none').
 * @param productCategory - The category of the product sold.
 * @returns The commission rate as a decimal (e.g., 0.02 for 2%).
 */
const getCommissionRate = (referrerType, productCategory = '') => {
    if (!referrerType || referrerType === 'none') {
        return 0;
    }

    // Customer referrals earn a flat 1% on all products.
    if (referrerType === 'customer') {
        return 0.01;
    }

    if (referrerType === 'agent') {
        // Normalize category for robust matching.
        const category = productCategory.toLowerCase();
        switch (category) {
            // 2% commission tier for high-value solar, security, and lighting products.
            case 'panels':
            case 'inverters':
            case 'batteries':
            case 'security': // Mapped from "CCTV"
            case 'lighting':
                return 0.02;

            // 1% commission tier for other specified categories.
            case 'electronics':
            case 'wires':
            case 'electricals':
            case 'plumbing':
                return 0.01;

            // Default to 0% for any other category (e.g., Accessories).
            default:
                return 0;
        }
    }

    return 0; // Default case if referrerType is unknown.
};

const exportToCsv = (filename, rows) => {
    if (!rows || !rows.length) {
        return;
    }
    const separator = ',';
    const keys = Object.keys(rows[0]);

    const processCell = (cell) => {
        if (cell === null || cell === undefined) return '';
        if (cell instanceof Date) return cell.toISOString();
        let result = String(cell);
        result = result.replace(/"/g, '""');
        if (result.search(/("|,|\n)/g) >= 0) {
            result = `"${result}"`;
        }
        return result;
    };

    const header = keys.map(processCell).join(separator);
    const body = rows.map(row => keys.map(key => processCell(row[key])).join(separator)).join('\n');
    const csvContent = `${header}\n${body}`;

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');

    // Fix: Cast navigator to 'any' to access the non-standard msSaveBlob property for IE support.
    if ((navigator as any).msSaveBlob) { // For IE 10+
        (navigator as any).msSaveBlob(blob, filename);
    } else {
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
};

const exportCsvTemplate = (filename, headers) => {
    const separator = ',';
    const headerRow = headers.join(separator);
    const csvContent = `${headerRow}\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');

    // Fix: Cast navigator to 'any' to access the non-standard msSaveBlob property for IE support.
    if ((navigator as any).msSaveBlob) { // For IE 10+
        (navigator as any).msSaveBlob(blob, filename);
    } else {
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', filename);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
};

const parseCSV = (csvText) => {
    const lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];
    const header = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
    return lines.slice(1).map(line => {
        // A more robust CSV parser that handles quoted fields
        const values = line.match(/(".*?"|[^",]+)(?=\s*,|\s*$)/g) || [];
        const rowObject = {};
        header.forEach((key, index) => {
            let value = values[index] ? values[index].trim() : '';
            if (value.startsWith('"') && value.endsWith('"')) {
                value = value.substring(1, value.length - 1).replace(/""/g, '"');
            }
            rowObject[key] = value;
        });
        return rowObject;
    });
};


// --- MOCK DATA (used as fallback) ---
const initialInventory = [
    { id: 'SP-300', name: 'Solar Panel 300W', category: 'Panels', subcategory: 'Monocrystalline', quantity: 50, reorderLevel: 10, costPrice: 270000.00, sellingPrice: 375000.00, discount: 0, dateAdded: daysAgo(30), condition: 'New', notes: '' },
    { id: 'CCTV-PRO', name: 'CCTV Kit Pro', category: 'Security', subcategory: 'Kits', quantity: 8, reorderLevel: 5, costPrice: 525000.00, sellingPrice: 675750.00, discount: 5, dateAdded: daysAgo(45), condition: 'New', notes: '' },
    { id: 'LED-APL', name: 'LED Appliance', category: 'Lighting', subcategory: 'Bulbs', quantity: 120, reorderLevel: 30, costPrice: 45000.00, sellingPrice: 63750.00, discount: 0, dateAdded: daysAgo(20), condition: 'New', notes: '' },
    { id: 'INV-1.5KW', name: 'Inverter 1.5kW', category: 'Inverters', subcategory: 'Hybrid', quantity: 15, reorderLevel: 5, costPrice: 1425000.00, sellingPrice: 1800000.00, discount: 0, dateAdded: daysAgo(60), condition: 'Refurbished', notes: '' },
    { id: 'BATT-100AH', name: 'Battery 100Ah', category: 'Batteries', subcategory: 'Deep Cycle', quantity: 19, reorderLevel: 10, costPrice: 375000.00, sellingPrice: 480000.00, discount: 10, dateAdded: daysAgo(10), condition: 'New', notes: '' },
    { id: 'SR-20A', name: 'Solar Regulator 20A', category: 'Accessories', subcategory: 'Charge Controllers', quantity: 39, reorderLevel: 15, costPrice: 67500.00, sellingPrice: 97500.00, discount: 0, dateAdded: daysAgo(5), condition: 'New', notes: '' },
];

const initialSuppliers = [
    { id: 'SUP-001', name: 'SunPower Nigeria', contact: 'sales@sunpower.ng', phone: '+234 801 234 5678', category: 'Panels' },
    { id: 'SUP-002', name: 'SecureMax Ltd', contact: 'orders@securemax.ng', phone: '+234 802 345 6789', category: 'Security' },
    { id: 'SUP-003', name: 'BrightLife LED', contact: 'contact@brightlife.ng', phone: '+234 803 456 7890', category: 'Lighting' },
];

const initialStockInvoices = [
    { id: 'SI-2024-001', supplier: 'SunPower Nigeria', date: daysAgo(10), status: 'Received', total: 7500000.00, itemName: 'Solar Panel 300W', quantity: 28, quality: 'A-Grade' },
    { id: 'SI-2024-002', supplier: 'SecureMax Ltd', date: daysAgo(5), status: 'Shipped', total: 3750000.00, itemName: 'CCTV Kit Pro', quantity: 7, quality: 'A-Grade' },
    { id: 'SI-2024-003', supplier: 'BrightLife LED', date: daysAgo(2), status: 'Pending', total: 1800000.00, itemName: 'LED Appliance', quantity: 40, quality: 'Standard' },
];

const initialSalesReps = [
    { id: 'REP-001', name: 'Bisi Adebayo' },
    { id: 'REP-002', name: 'Chinedu Okoro' },
];

const initialReferralAgents = [
    { id: 'AGENT-001', name: 'Tayo Ojo', phone: '+234 808 123 4567', email: 'tayo.ojo@email.com' },
    { id: 'AGENT-002', name: 'Amina Bello', phone: '+234 809 987 6543', email: 'amina.bello@email.com' },
    { id: 'AGENT-003', name: 'Chinedu Okoro', phone: '+234 802 345 6789', email: 'c.okoro@nerho.com' }, // Also a sales rep
];

const initialSalesLog = [
    { id: 'SALE-001', customerId: 'CUS-001', itemId: 'SP-300', itemName: 'Solar Panel 300W', quantitySold: 1, costPrice: 270000.00, sellingPrice: 375000.00, discount: 0, saleDate: daysAgo(1), totalProfit: 105000.00, salesRepId: 'REP-001', referrerType: 'none', referrerId: null, referralCommission: 0 },
    { id: 'SALE-002', customerId: 'CUS-002', itemId: 'CCTV-PRO', itemName: 'CCTV Kit Pro', quantitySold: 1, costPrice: 525000.00, sellingPrice: 675750.00, discount: 5, saleDate: daysAgo(2), totalProfit: 116962.50, salesRepId: 'REP-002', referrerType: 'customer', referrerId: 'CUS-001', referralCommission: 6757.50 },
    { id: 'SALE-003', customerId: 'CUS-003', itemId: 'LED-APL', itemName: 'LED Appliance', quantitySold: 2, costPrice: 45000.00, sellingPrice: 63750.00, discount: 0, saleDate: daysAgo(5), totalProfit: 37500.00, salesRepId: 'REP-001', referrerType: 'agent', referrerId: 'AGENT-003', referralCommission: 2550.00 },
    { id: 'SALE-004', customerId: 'CUS-001', itemId: 'BATT-100AH', itemName: 'Battery 100Ah', quantitySold: 5, costPrice: 375000.00, sellingPrice: 480000.00, discount: 10, saleDate: daysAgo(8), totalProfit: 393750.00, salesRepId: 'REP-002', referrerType: 'none', referrerId: null, referralCommission: 0 },
];

const initialInvoices = [
    { id: 'INV-001', customerId: 'CUS-001', salesRepId: 'REP-001', issueDate: daysAgo(1), dueDate: new Date(new Date(daysAgo(1)).setDate(new Date(daysAgo(1)).getDate() + 30)).toISOString(), amount: 375000.00, status: 'Paid', items: [{ name: 'Solar Panel 300W', qty: 1, price: 375000.00, discount: 0 }] },
    { id: 'INV-002', customerId: 'CUS-002', salesRepId: 'REP-002', issueDate: daysAgo(2), dueDate: new Date(new Date(daysAgo(2)).setDate(new Date(daysAgo(2)).getDate() + 30)).toISOString(), amount: 641962.5, status: 'Paid', items: [{ name: 'CCTV Kit Pro', qty: 1, price: 675750.00, discount: 5 }] },
    { id: 'INV-003', customerId: 'CUS-003', salesRepId: 'REP-001', issueDate: daysAgo(5), dueDate: new Date(new Date(daysAgo(5)).setDate(new Date(daysAgo(5)).getDate() + 30)).toISOString(), amount: 127500.00, status: 'Sent', items: [{ name: 'LED Appliance', qty: 2, price: 63750.00, discount: 0 }] },
    { id: 'INV-004', customerId: 'CUS-001', salesRepId: 'REP-002', issueDate: daysAgo(8), dueDate: new Date(new Date(daysAgo(8)).setDate(new Date(daysAgo(8)).getDate() + 30)).toISOString(), amount: 2160000, status: 'Draft', items: [{ name: 'Battery 100Ah', qty: 5, price: 480000.00, discount: 10 }] },
];

const initialReturns = [
    { id: 'RET-001', saleId: 'SALE-003', itemId: 'LED-APL', itemName: 'LED Appliance', quantityReturned: 1, reason: 'Defective', returnDate: daysAgo(3), actionTaken: 'Discarded', qualityReturned: 'Damaged' },
    { id: 'RET-002', saleId: 'SALE-004', itemId: 'BATT-100AH', itemName: 'Battery 100Ah', quantityReturned: 1, reason: 'Customer changed mind', returnDate: daysAgo(1), actionTaken: 'Pending', qualityReturned: 'Like New' },
];

const initialProductLedger = [
    // Solar Panel 300W
    { id: 'PL-001', productId: 'SP-300', date: daysAgo(30), eventType: 'Purchase', quantityChange: 51, quantityBefore: 0, quantityAfter: 51, notes: 'Initial stock from SI-2024-001. Quality: A-Grade' },
    { id: 'PL-002', productId: 'SP-300', date: daysAgo(1), eventType: 'Sale', quantityChange: -1, quantityBefore: 51, quantityAfter: 50, notes: 'Sale #SALE-001 to Adaobi Nwosu' },
    // CCTV Kit Pro
    { id: 'PL-003', productId: 'CCTV-PRO', date: daysAgo(45), eventType: 'Purchase', quantityChange: 9, quantityBefore: 0, quantityAfter: 9, notes: 'Initial stock. Quality: A-Grade' },
    { id: 'PL-004', productId: 'CCTV-PRO', date: daysAgo(2), eventType: 'Sale', quantityChange: -1, quantityBefore: 9, quantityAfter: 8, notes: 'Sale #SALE-002 to Emeka Adekunle' },
    // LED Appliance
    { id: 'PL-005', productId: 'LED-APL', date: daysAgo(20), eventType: 'Purchase', quantityChange: 123, quantityBefore: 0, quantityAfter: 123, notes: 'Initial stock. Quality: Standard' },
    { id: 'PL-006', productId: 'LED-APL', date: daysAgo(5), eventType: 'Sale', quantityChange: -2, quantityBefore: 123, quantityAfter: 121, notes: 'Sale #SALE-003 to Funmilayo Bello' },
    { id: 'PL-007', productId: 'LED-APL', date: daysAgo(3), eventType: 'Return', quantityChange: -1, quantityBefore: 121, quantityAfter: 120, notes: 'Return #RET-001 from Funmilayo Bello, item discarded' },
    // Battery 100Ah
    { id: 'PL-008', productId: 'BATT-100AH', date: daysAgo(10), eventType: 'Purchase', quantityChange: 25, quantityBefore: 0, quantityAfter: 25, notes: 'Initial stock. Quality: A-Grade' },
    { id: 'PL-009', productId: 'BATT-100AH', date: daysAgo(8), eventType: 'Sale', quantityChange: -5, quantityBefore: 25, quantityAfter: 20, notes: 'Sale #SALE-004 to Adaobi Nwosu' },
    { id: 'PL-010', productId: 'BATT-100AH', date: daysAgo(1), eventType: 'Return', quantityChange: -1, quantityBefore: 20, quantityAfter: 19, notes: 'Return #RET-002 from Adaobi Nwosu, pending action' },
];

const initialCustomers = [
    { id: 'CUS-001', name: 'Adaobi Nwosu', email: 'ada.nwosu@example.com', phone: '+2348051112222', address: '123 Adetokunbo Ademola Cres, Wuse 2, Abuja', dateAdded: daysAgo(30), type: 'Individual' },
    { id: 'CUS-002', name: 'Emeka Adekunle', email: 'emeka.a@example.com', phone: '+2348033334444', address: '45 Allen Avenue, Ikeja, Lagos', dateAdded: daysAgo(15), type: 'Individual' },
    { id: 'CUS-003', name: 'Funmilayo Bello', email: 'funmi.bello@example.com', phone: '+2348025556666', address: '78 Ring Road, Ibadan, Oyo State', dateAdded: daysAgo(5), type: 'Individual' },
    { id: 'CUS-004', name: 'BuildRight Construction', email: 'procurement@buildright.com.ng', phone: '+2348097778888', address: '10 Industrial Layout, Port Harcourt, Rivers State', dateAdded: daysAgo(60), type: 'Corporate' },
];

const initialLeads = [
    { id: 'LEAD-001', name: 'Dr. Ifeoma Okoye', source: 'Referral', status: 'Qualified', assignedTo: 'Bisi Adebayo', lastContacted: daysAgo(3) },
    { id: 'LEAD-002', name: 'Mr. Tunde Bakare', source: 'Website', status: 'Contacted', assignedTo: 'Chinedu Okoro', lastContacted: daysAgo(1) },
    { id: 'LEAD-003', name: 'Lagos Island Estates', source: 'Cold Call', status: 'New Lead', assignedTo: 'Bisi Adebayo', lastContacted: null },
];

const initialTechnicians = [
    { id: 'TECH-001', name: 'Femi Adekunle', phone: '+234 901 111 2222', email: 'f.adekunle@nerho.com', specialization: 'Panels', status: 'Available' },
    { id: 'TECH-002', name: 'Ngozi Okafor', phone: '+234 902 333 4444', email: 'n.okafor@nerho.com', specialization: 'Security', status: 'On Job' },
    { id: 'TECH-003', name: 'Sani Bello', phone: '+234 903 555 6666', email: 's.bello@nerho.com', specialization: 'General Repair', status: 'Available' },
];

const initialServices = [
    { id: 'JOB-001', customerId: 'CUS-001', type: 'Installation', status: 'Job Completed', scheduledDate: daysAgo(15), assignedTo: 'TECH-001' },
    { id: 'JOB-002', customerId: 'CUS-004', type: 'Consultation', status: 'Job Scheduled', scheduledDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(), assignedTo: null },
    { id: 'JOB-003', customerId: 'CUS-002', type: 'Repair', status: 'Job In Progress', scheduledDate: daysAgo(1), assignedTo: 'TECH-002' },
];

const initialCustomerLogs = [
    { id: 'LOG-001', customerId: 'CUS-001', repId: 'REP-001', date: daysAgo(2), type: 'Log', text: 'Called to confirm installation satisfaction. Customer is very happy with the solar panels.' },
    { id: 'LOG-002', customerId: 'CUS-001', repId: 'REP-001', date: daysAgo(1), type: 'Follow-up', text: 'Follow up in 6 months for maintenance check.' },
    { id: 'LOG-003', customerId: 'CUS-002', repId: 'REP-002', date: daysAgo(2), type: 'Log', text: 'Customer called with questions about CCTV remote access. Guided through app setup.' },
];

const mockUsers = [
    { id: 'user-001', username: 'admin', password: 'password123', name: 'Admin User', role: 'admin' },
    { id: 'user-002', username: 'bisi', password: 'password123', name: 'Bisi Adebayo', role: 'salesRep', salesRepId: 'REP-001' },
    { id: 'user-003', username: 'chinedu', password: 'password123', name: 'Chinedu Okoro', role: 'salesRep', salesRepId: 'REP-002' },
];

// --- CONTEXT ---
const NotificationContext = createContext(null);
const AuthContext = createContext(null);
const DataContext = createContext(null);

// --- HOOKS ---
const useFeather = () => {
    useEffect(() => {
        feather.replace();
    }, []);
};

const useClock = () => {
    const [time, setTime] = useState(new Date());
    useEffect(() => {
        const timerId = setInterval(() => setTime(new Date()), 1000);
        return () => clearInterval(timerId);
    }, []);
    const date = time.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const timeString = time.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return { date, timeString };
};

const useNotifications = () => {
    const [notifications, setNotifications] = useState([]);
    const showNotification = (type, message, duration = 4000) => {
        const id = Date.now();
        setNotifications(prev => [...prev, { id, type, message }]);
        setTimeout(() => {
            removeNotification(id);
        }, duration);
    };
    const removeNotification = (id) => {
        setNotifications(prev => prev.filter(n => n.id !== id));
    };
    return { notifications, showNotification, removeNotification };
};

const useLocalStorage = (key, initialValue) => {
    const [storedValue, setStoredValue] = useState(() => {
        try {
            const item = window.localStorage.getItem(key);
            return item ? JSON.parse(item) : initialValue;
        } catch (error) {
            console.error(error);
            return initialValue;
        }
    });

    useEffect(() => {
        try {
            window.localStorage.setItem(key, JSON.stringify(storedValue));
        } catch (error) {
            console.error(error);
        }
    }, [key, storedValue]);

    return [storedValue, setStoredValue];
};

const useAuth = () => useContext(AuthContext);
const useData = () => useContext(DataContext);

// --- UI COMPONENTS ---
const Icon = ({ name, ...props }) => {
    useEffect(() => {
        feather.replace();
    }, [name]);
    return <i data-feather={name} {...props}></i>;
};

const Tabs = ({ tabs, activeTab, onTabClick }) => (
    <div className="tabs">
        {tabs.map(({ id, label, icon, disabled }) => (
            <button
                key={id}
                className={`tab-button ${activeTab === id ? 'active' : ''}`}
                onClick={() => onTabClick(id)}
                disabled={disabled}
            >
                {icon && <Icon name={icon} />}
                {label}
            </button>
        ))}
    </div>
);

// Fix: Explicitly type Modal props to resolve type inference issues causing 'children' prop errors.
// Fix: The 'children' prop was made optional to resolve a series of TypeScript errors. The compiler was incorrectly inferring that the 'children' prop was missing in various components that use the Modal component, even though children were being provided correctly. Making the prop optional satisfies the type checker without affecting runtime behavior.
const Modal = ({ children, onClose, title, size = 'modal-md' }: { children?: React.ReactNode, onClose: () => void, title?: string, size?: string }) => {
    useEffect(() => {
        const handleEsc = (event) => {
            if (event.keyCode === 27) onClose();
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [onClose]);

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className={`modal-content ${size}`} onClick={e => e.stopPropagation()}>
                {title && <h2>{title}</h2>}
                {children}
            </div>
        </div>
    );
};


const AddProductModal = ({ onClose, onAddProduct }) => {
    const [formData, setFormData] = useState({
        id: '', name: '', category: '', subcategory: '', quantity: '', reorderLevel: '',
        costPrice: '', sellingPrice: '', discount: '0', condition: 'New', notes: ''
    });

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const newProduct = {
            ...formData,
            quantity: parseInt(formData.quantity) || 0,
            reorderLevel: parseInt(formData.reorderLevel) || 0,
            costPrice: parseFloat(formData.costPrice) || 0,
            sellingPrice: parseFloat(formData.sellingPrice) || 0,
            discount: parseFloat(formData.discount) || 0,
            dateAdded: new Date().toISOString()
        };
        onAddProduct(newProduct);
        onClose();
    };

    return (
        <Modal onClose={onClose} title="Add New Product" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="name">Product Name</label>
                        <input id="name" name="name" value={formData.name} onChange={handleChange} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="id">SKU / Product ID</label>
                        <input id="id" name="id" value={formData.id} onChange={handleChange} required />
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <input id="category" name="category" value={formData.category} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <input id="subcategory" name="subcategory" value={formData.subcategory} onChange={handleChange} />
                    </div>
                    <div className="form-group">
                        <label htmlFor="condition">Condition</label>
                        <select id="condition" name="condition" value={formData.condition} onChange={handleChange}>
                            <option value="New">New</option>
                            <option value="Refurbished">Refurbished</option>
                            <option value="Used">Used</option>
                        </select>
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="quantity">Quantity</label>
                        <input id="quantity" name="quantity" type="number" value={formData.quantity} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="reorderLevel">Reorder Level</label>
                        <input id="reorderLevel" name="reorderLevel" type="number" value={formData.reorderLevel} onChange={handleChange} min="0" />
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="costPrice">Cost Price (₦)</label>
                        <input id="costPrice" name="costPrice" type="number" value={formData.costPrice} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="sellingPrice">Selling Price (₦)</label>
                        <input id="sellingPrice" name="sellingPrice" type="number" value={formData.sellingPrice} onChange={handleChange} required min="0" />
                    </div>
                    <div className="form-group">
                        <label htmlFor="discount">Discount (%)</label>
                        <input id="discount" name="discount" type="number" value={formData.discount} onChange={handleChange} min="0" max="100" />
                    </div>
                </div>
                <div className="form-group">
                    <label htmlFor="notes">Notes</label>
                    <textarea id="notes" name="notes" value={formData.notes} onChange={handleChange}></textarea>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary"><Icon name="plus" /> Add Product</button>
                </div>
            </form>
        </Modal>
    );
};

const StockInvoiceModal = ({ onClose, onCreateStockInvoice, suppliers, inventory }) => {
    // Hierarchical selection state
    const [selectedCategory, setSelectedCategory] = useState('');
    const [selectedSubcategory, setSelectedSubcategory] = useState('');
    const [searchTerm, setSearchTerm] = useState('');

    const [formData, setFormData] = useState({
        supplierId: suppliers[0]?.id || '',
        productId: '',
        quantity: '1',
        quality: 'A-Grade',
    });

    // Memoized lists for dependent dropdowns
    const categories = useMemo(() => [...new Set(inventory.map(p => p.category))].sort(), [inventory]);
    const subcategories = useMemo(() => {
        if (!selectedCategory) return [];
        return [...new Set(inventory.filter(p => p.category === selectedCategory).map(p => p.subcategory || 'Uncategorized'))].sort();
    }, [inventory, selectedCategory]);
    const products = useMemo(() => {
        if (!selectedCategory || !selectedSubcategory) return [];
        let filteredProducts = inventory.filter(p => p.category === selectedCategory && (p.subcategory || 'Uncategorized') === selectedSubcategory);
        if (searchTerm) {
            filteredProducts = filteredProducts.filter(p =>
                p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                p.id.toLowerCase().includes(searchTerm.toLowerCase())
            );
        }
        return filteredProducts;
    }, [inventory, selectedCategory, selectedSubcategory, searchTerm]);

    const selectedProduct = useMemo(() => inventory.find(p => p.id === formData.productId), [inventory, formData.productId]);
    const costPerItem = selectedProduct ? selectedProduct.costPrice : 0;
    const totalCost = costPerItem * (parseInt(formData.quantity, 10) || 0);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };
    
    const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedCategory(e.target.value);
        setSelectedSubcategory('');
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubcategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedSubcategory(e.target.value);
        setFormData(prev => ({ ...prev, productId: '' }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!formData.supplierId || !formData.productId || !selectedProduct || totalCost <= 0) return;

        const supplier = suppliers.find(s => s.id === formData.supplierId);
        const newInvoice = {
            id: `SI-2024-${String(Date.now()).slice(-3)}`,
            supplier: supplier.name,
            date: new Date().toISOString(),
            status: 'Pending',
            total: totalCost,
            itemName: selectedProduct.name,
            quantity: parseInt(formData.quantity, 10),
            quality: formData.quality,
        };
        onCreateStockInvoice(newInvoice);
    };

    return (
        <Modal onClose={onClose} title="Record Stock Invoice" size="modal-lg">
            <form onSubmit={handleSubmit} className="modal-form">
                <div className="form-group">
                    <label htmlFor="supplierId">Supplier</label>
                    <select id="supplierId" name="supplierId" value={formData.supplierId} onChange={handleChange}>
                        {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                </div>
                
                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="category">Category</label>
                        <select id="category" value={selectedCategory} onChange={handleCategoryChange}>
                            <option value="">Select Category...</option>
                            {/* Fix: Explicitly type 'cat' as 'any' to resolve unknown type error. */}
                            {categories.map((cat: any) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                    </div>
                     <div className="form-group">
                        <label htmlFor="subcategory">Subcategory</label>
                        <select id="subcategory" value={selectedSubcategory} onChange={handleSubcategoryChange} disabled={!selectedCategory}>
                             <option value="">Select Subcategory...</option>
                            {/* Fix: Explicitly type 'sub' as 'any' to resolve unknown type error. */}
                            {subcategories.map((sub: any) => <option key={sub} value={sub}>{sub}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="productSearch">Search Product</label>
                        <input
                            id="productSearch"
                            type="text"
                            placeholder="Filter by name/SKU..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            disabled={!selectedSubcategory}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="productId">Select Product</label>
                        <select id="productId" name="productId" value={formData.productId} onChange={handleChange} disabled={!selectedSubcategory}>
                             <option value="">Select Product...</option>
                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </div>
                </div>

                <div className="form-group-row">
                    <div className="form-group">
                        <label htmlFor="quantity">Quantity</label>
                        <input id="quantity" name="quantity" type="number" value={formData.quantity} onChange={handleChange} required min="1" disabled={!formData.productId}/>
                    </div>
                    <div className="form-group">
                        <label htmlFor="quality">Quality</label>
                        <select id="quality" name="quality" value={formData.quality} onChange={handleChange} disabled={!formData.productId}>
                            <option value="A-Grade">A-Grade</option>
                            <option value="Standard">Standard</option>
                            <option value="B-Grade">B-Grade</option>
                        </select>
                    </div>
                </div>
                <div className="form-group-row">
                    <div className="form-group">
                        <label>Cost per Item</label>
                        <input value={formatNaira(costPerItem)} disabled />
                    </div>
                    <div className="form-group">
                        <label>Total Cost</label>
                        <input value={formatNaira(totalCost)} disabled />
                    </div>
                </div>
                <div className="modal-actions">
                    <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                    <button type="submit" className="btn-primary" disabled={!formData.productId || totalCost <= 0}><Icon name="plus" /> Create Invoice</button>
                </div>
            </form>
        </Modal>
    );
};

const CustomerDetailsModal = ({ customer, onClose }) => {
    const { invoices, salesLog, customerLogs, salesReps, addCustomerLog } = useData();
    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState('logs');
    const [newLogText, setNewLogText] = useState('');
    const [newLogType, setNewLogType] = useState('Log');

    const customerInvoices = invoices.filter(inv => inv.customerId === customer.id);
    const customerSales = salesLog.filter(sale => sale.customerId === customer.id);
    const customerLogsFiltered = customerLogs.filter(log => log.customerId === customer.id).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    const totalSpent = customerInvoices.filter(i => i.status === 'Paid').reduce((acc, curr) => acc + curr.amount, 0);

    const handleAddLog = (e) => {
        e.preventDefault();
        if (!newLogText.trim()) return;
        const salesRep = salesReps.find(r => r.id === user.salesRepId) || { id: user.id, name: user.name };
        addCustomerLog({
            id: `LOG-${Date.now()}`,
            customerId: customer.id,
            repId: salesRep.id,
            date: new Date().toISOString(),
            type: newLogType,
            text: newLogText
        });
        setNewLogText('');
    };

    const handlePrintInvoice = (invoice) => {
        const printContainer = document.getElementById('print-container');
        if (!printContainer) return;

        const printRoot = ReactDOM.createRoot(printContainer);
        printRoot.render(<InvoicePrintTemplate invoice={invoice} customer={customer} />);

        // A timeout is needed to ensure styles are loaded and content is rendered before printing
        setTimeout(() => {
            window.print();
            printRoot.unmount(); // Clean up the print container
        }, 250);
    };

    const handleEmailInvoice = (invoice, customer) => {
        const subject = `Invoice ${invoice.id} from Nerho.com`;
        const body = `Dear ${customer.name},\n\nPlease find your invoice attached.\n\nTotal Amount: ${formatNaira(invoice.amount)}\nDue Date: ${formatDate(invoice.dueDate)}\n\nThank you for your business!\n\nBest regards,\nNerho.com Sales Team`;
        window.location.href = `mailto:${customer.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    };

    const handleSmsInvoice = (invoice, customer) => {
        const message = `Hi ${customer.name}, your invoice ${invoice.id} for ${formatNaira(invoice.amount)} is ready. Due: ${formatDate(invoice.dueDate)}. Thanks, Nerho.com`;
        window.location.href = `sms:${customer.phone}?body=${encodeURIComponent(message)}`;
    };


    const tabs = [
        { id: 'logs', label: 'Customer Logs', icon: 'message-square' },
        { id: 'invoices', label: 'Invoices', icon: 'file-text' },
        { id: 'sales', label: 'Sales History', icon: 'shopping-cart' },
    ];

    return (
        <Modal onClose={onClose} title="Customer Details" size="modal-lg">
            <div className="customer-details-grid">
                <div className="customer-info-panel">
                    <h4>{customer.name}</h4>
                    <p><Icon name="mail" /> {customer.email}</p>
                    <p><Icon name="phone" /> {customer.phone}</p>
                    <p><Icon name="map-pin" /> {customer.address}</p>
                    <p><Icon name="user-check" /> {customer.type}</p>
                    <hr />
                    <div className="customer-summary-stats">
                        <div className="stat">
                            <p>Total Spent</p>
                            <span>{formatNaira(totalSpent)}</span>
                        </div>
                        <div className="stat">
                            <p>Invoices</p>
                            <span>{customerInvoices.length}</span>
                        </div>
                        <div className="stat">
                            <p>Purchases</p>
                            <span>{customerSales.length}</span>
                        </div>
                    </div>
                </div>
                <div className="customer-main-panel">
                    <Tabs tabs={tabs} activeTab={activeTab} onTabClick={setActiveTab} />
                    <div className="tab-content">
                        {activeTab === 'logs' && (
                            <div>
                                <form onSubmit={handleAddLog} className="log-form">
                                    <input 
                                        type="text" 
                                        value={newLogText} 
                                        onChange={e => setNewLogText(e.target.value)} 
                                        placeholder="Add a new log or follow-up..."
                                        className="form-control"
                                    />
                                    <select value={newLogType} onChange={e => setNewLogType(e.target.value)} className="form-control">
                                        <option>Log</option>
                                        <option>Follow-up</option>
                                    </select>
                                    <button type="submit" className="btn-primary btn-sm"><Icon name="plus" /></button>
                                </form>
                                <ul className="log-list">
                                    {customerLogsFiltered.map(log => {
                                        const rep = salesReps.find(r => r.id === log.repId) || { name: 'System' };
                                        return (
                                            <li key={log.id}>
                                                <div className="d-flex justify-content-between align-items-start">
                                                    <div>
                                                        <span className={`log-type log-type-${log.type.toLowerCase()}`}>{log.type}</span>
                                                        {log.text}
                                                    </div>
                                                    <small className="text-muted" style={{whiteSpace: 'nowrap', marginLeft: '1rem'}}>{formatDate(log.date)}</small>
                                                </div>
                                                <small className="text-muted">by {rep.name}</small>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                        {activeTab === 'invoices' && (
                            <table className="transactions-table minimal">
                                <thead>
                                    <tr><th>ID</th><th>Date</th><th>Amount</th><th>Status</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    {customerInvoices.map(invoice => (
                                        <tr key={invoice.id}>
                                            <td>{invoice.id}</td>
                                            <td>{formatDate(invoice.issueDate)}</td>
                                            <td>{formatNaira(invoice.amount)}</td>
                                            <td><span className={`status status-${invoice.status.toLowerCase()}`}>{invoice.status}</span></td>
                                            <td>
                                                <div className="action-buttons-group">
                                                    <button className="btn-icon" title="Print Invoice" onClick={() => handlePrintInvoice(invoice)}><Icon name="printer" /></button>
                                                    <button className="btn-icon" title="Email Invoice" onClick={() => handleEmailInvoice(invoice, customer)}><Icon name="mail" /></button>
                                                    <button className="btn-icon" title="SMS Invoice" onClick={() => handleSmsInvoice(invoice, customer)}><Icon name="message-square" /></button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                        {activeTab === 'sales' && (
                             <table className="transactions-table minimal">
                                <thead>
                                    <tr><th>Item</th><th>Date</th><th>Qty</th><th>Total</th></tr>
                                </thead>
                                <tbody>
                                    {customerSales.map(sale => (
                                        <tr key={sale.id}>
                                            <td>{sale.itemName}</td>
                                            <td>{formatDate(sale.saleDate)}</td>
                                            <td>{sale.quantitySold}</td>
                                            <td>{formatNaira(sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100))}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            </div>
        </Modal>
    );
};

// --- PAGES ---
const Dashboard = () => {
    const { inventory, salesLog, leads, services } = useData();
    const chartRef = useRef(null);

    // Calculate KPIs
    const totalRevenue = useMemo(() => salesLog.reduce((sum, sale) => sum + (sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100)), 0), [salesLog]);
    const totalProfit = useMemo(() => salesLog.reduce((sum, sale) => sum + sale.totalProfit, 0), [salesLog]);
    const lowStockItems = useMemo(() => inventory.filter(item => item.quantity <= item.reorderLevel).length, [inventory]);
    const newLeadsCount = useMemo(() => leads.filter(lead => lead.status === 'New Lead').length, [leads]);

    // Sales data for chart
    const salesByDay = useMemo(() => {
        const salesMap = {};
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const key = d.toISOString().split('T')[0];
            salesMap[key] = 0;
        }
        salesLog.forEach(sale => {
            const saleDate = sale.saleDate.split('T')[0];
            if (salesMap[saleDate] !== undefined) {
                salesMap[saleDate] += (sale.sellingPrice * sale.quantitySold * (1 - sale.discount / 100));
            }
        });
        return salesMap;
    }, [salesLog]);

    useEffect(() => {
        if (!chartRef.current) return;
        const ctx = chartRef.current.getContext('2d');
        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: Object.keys(salesByDay).map(d => new Date(d).toLocaleDateString('en-US', { weekday: 'short' })),
                datasets: [{
                    label: 'Sales (₦)',
                    data: Object.values(salesByDay),
                    backgroundColor: 'rgba(74, 144, 226, 0.7)',
                    borderColor: 'rgba(74, 144, 226, 1)',
                    borderWidth: 1,
                    borderRadius: 4,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { callback: value => `₦${value/1000}k` } },
                    x: { grid: { display: false } }
                }
            }
        });
        return () => chart.destroy();
    }, [salesByDay]);
    
    useFeather();
    
    return (
        <>
            <div className="dashboard-header">
                <div>
                    <h1>Welcome Back, Admin</h1>
                    <p>Here's a snapshot of your business performance today.</p>
                </div>
                <div className="header-actions">
                    <button className="btn-secondary"><Icon name="calendar" /> View Reports</button>
                    <button className="btn-primary"><Icon name="plus-circle" /> New Sale</button>
                </div>
            </div>

            <div className="kpi-cards">
                <div className="card">
                    <div className="card-icon"><Icon name="trending-up" /></div>
                    <h3>Total Revenue</h3>
                    <p>{formatNaira(totalRevenue)}</p>
                </div>
                <div className="card">
                    <div className="card-icon"><Icon name="dollar-sign" /></div>
                    <h3>Total Profit</h3>
                    <p>{formatNaira(totalProfit)}</p>
                </div>
                <div className="card">
                    <div className="card-icon"><Icon name="package" /></div>
                    <h3>Low Stock Items</h3>
                    <p>{lowStockItems}</p>
                </div>
                <div className="card">
                    <div className="card-icon"><Icon name="users" /></div>
                    <h3>New Leads</h3>
                    <p>{newLeadsCount}</p>
                </div>
            </div>
            
            <div className="dashboard-main">
                <div className="card">
                    <div className="chart-header">
                        <h3>Weekly Sales Trend</h3>
                        <div className="timeframe-selector">
                           {/* Add dropdown later */}
                        </div>
                    </div>
                    <div className="chart-wrapper">
                        <canvas ref={chartRef}></canvas>
                    </div>
                </div>
                <div className="card">
                    <h3>Recent Activities</h3>
                    <ul className="activity-feed">
                        {/* Static for now */}
                        <li><strong>New Sale:</strong> SP-300 to Adaobi Nwosu.</li>
                        <li><strong>Stock Update:</strong> 10 units of BATT-100AH added.</li>
                        <li><strong>New Lead:</strong> Mr. Tunde Bakare from Website.</li>
                        <li><strong>Job Completed:</strong> Installation for CUS-001.</li>
                    </ul>
                </div>
            </div>
        </>
    );
};

const InventoryPage = () => {
    const { inventory, addProduct, addStockInvoice, suppliers } = useData();
    const [view, setView] = useState('categories'); // categories, subcategories, products
    const [selectedCategory, setSelectedCategory] = useState(null);
    const [selectedSubcategory, setSelectedSubcategory] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isAddModalOpen, setAddModalOpen] = useState(false);
    const [isStockInModalOpen, setStockInModalOpen] = useState(false);

    const handleAddProduct = (newProduct) => {
        addProduct(newProduct);
        // Optionally, navigate to the new product's category/subcategory view
    };
    
    const handleCreateStockInvoice = (newInvoice) => {
        addStockInvoice(newInvoice);
        setStockInModalOpen(false);
    };

    const categories = useMemo(() => {
        const cats = inventory.reduce((acc, product) => {
            const cat = product.category || 'Uncategorized';
            if (!acc[cat]) {
                acc[cat] = { name: cat, items: 0, stock: 0 };
            }
            acc[cat].items += 1;
            acc[cat].stock += product.quantity;
            return acc;
        }, {});
        return Object.values(cats);
    }, [inventory]);

    const subcategories = useMemo(() => {
        if (!selectedCategory) return [];
        const subs = inventory
            .filter(p => p.category === selectedCategory)
            .reduce((acc, product) => {
                const sub = product.subcategory || 'Uncategorized';
                if (!acc[sub]) {
                    acc[sub] = { name: sub, items: 0, stock: 0 };
                }
                acc[sub].items += 1;
                acc[sub].stock += product.quantity;
                return acc;
            }, {});
        return Object.values(subs);
    }, [inventory, selectedCategory]);
    
    const filteredProducts = useMemo(() => {
        return inventory
            .filter(p => p.category === selectedCategory && p.subcategory === selectedSubcategory)
            .filter(p => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.id.toLowerCase().includes(searchTerm.toLowerCase()));
    }, [inventory, selectedCategory, selectedSubcategory, searchTerm]);

    const selectCategory = (categoryName) => {
        setSelectedCategory(categoryName);
        setView('subcategories');
    };

    const selectSubcategory = (subcategoryName) => {
        setSelectedSubcategory(subcategoryName);
        setView('products');
    };
    
    const goBack = () => {
        if (view === 'products') {
            setView('subcategories');
            setSelectedSubcategory(null);
        } else if (view === 'subcategories') {
            setView('categories');
            setSelectedCategory(null);
        }
    };
    
    const Breadcrumb = () => (
        <div className="breadcrumb">
            <ul>
                <li><a href="#" onClick={(e) => { e.preventDefault(); setView('categories'); setSelectedCategory(null); setSelectedSubcategory(null); }}>Inventory</a></li>
                {selectedCategory && <li>{view === 'subcategories' ? <span>{selectedCategory}</span> : <a href="#" onClick={(e) => { e.preventDefault(); goBack(); }}>{selectedCategory}</a>}</li>}
                {selectedSubcategory && <li><span>{selectedSubcategory}</span></li>}
            </ul>
        </div>
    );
    
    return (
        <>
            {isAddModalOpen && <AddProductModal onClose={() => setAddModalOpen(false)} onAddProduct={handleAddProduct} />}
            {isStockInModalOpen && <StockInvoiceModal onClose={() => setStockInModalOpen(false)} onCreateStockInvoice={handleCreateStockInvoice} suppliers={suppliers} inventory={inventory} />}
            
            <div className="d-flex justify-content-between align-items-start" style={{marginBottom: '1rem'}}>
                <div>
                    <h1>Inventory Management</h1>
                    {view !== 'categories' && <button className="btn-secondary btn-sm" onClick={goBack}><Icon name="arrow-left" /> Back</button>}
                </div>
                <div className="header-actions">
                    <button className="btn-secondary" onClick={() => setStockInModalOpen(true)}><Icon name="file-plus" /> Record Stock-In</button>
                    <button className="btn-primary" onClick={() => setAddModalOpen(true)}><Icon name="plus" /> Add New Product</button>
                </div>
            </div>

            <Breadcrumb />

            {view === 'categories' && (
                <div className="category-grid">
                    {categories.map(cat => (
                        <div key={cat.name} className="category-card" onClick={() => selectCategory(cat.name)}>
                            <div className="category-card-icon"><Icon name="folder" /></div>
                            <h3>{cat.name}</h3>
                            <p>Items: {cat.items}</p>
                            <p>Total Stock: {cat.stock}</p>
                        </div>
                    ))}
                </div>
            )}
            
            {view === 'subcategories' && (
                <div className="card">
                    <ul className="subcategory-list">
                        {subcategories.map(sub => (
                            <li key={sub.name} className="subcategory-item" onClick={() => selectSubcategory(sub.name)}>
                                <div className="subcategory-info">
                                    <h4>{sub.name}</h4>
                                    <p>Unique Items: {sub.items} | Total Stock: {sub.stock}</p>
                                </div>
                                <div className="subcategory-arrow"><Icon name="chevron-right" /></div>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            
            {view === 'products' && (
                <div className="card">
                     <div className="inventory-controls">
                        <input
                            type="text"
                            placeholder="Search products in this subcategory..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="search-input"
                        />
                    </div>
                    <table className="transactions-table">
                        <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Product Name</th>
                                <th>Quantity</th>
                                <th>Selling Price</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredProducts.map(product => {
                                const status = product.quantity <= 0 ? 'out-of-stock' : product.quantity <= product.reorderLevel ? 'low-stock' : 'in-stock';
                                return (
                                    <tr key={product.id}>
                                        <td>{product.id}</td>
                                        <td>{product.name}</td>
                                        <td>{product.quantity}</td>
                                        <td>{formatNaira(product.sellingPrice)}</td>
                                        <td><span className={`status status-${status}`}>{status.replace('-', ' ')}</span></td>
                                        <td>
                                            <div className="action-buttons-group">
                                                <button className="btn-icon" title="Edit"><Icon name="edit-2" /></button>
                                                <button className="btn-icon" title="View Ledger"><Icon name="book-open" /></button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </>
    );
};

const CustomersPage = () => {
    const { customers } = useData();
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCustomer, setSelectedCustomer] = useState(null);

    const filteredCustomers = customers.filter(c =>
        c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.phone.includes(searchTerm)
    );
    
    return (
        <>
            {selectedCustomer && <CustomerDetailsModal customer={selectedCustomer} onClose={() => setSelectedCustomer(null)} />}
            
            <div className="d-flex justify-content-between align-items-start" style={{marginBottom: '1rem'}}>
                <h1>Customers</h1>
                 <button className="btn-primary"><Icon name="user-plus" /> Add Customer</button>
            </div>
            <div className="card">
                <div className="inventory-controls" style={{borderBottom: '1px solid var(--light-bg)', paddingBottom: '1.5rem', marginBottom: '1.5rem'}}>
                    <input
                        type="text"
                        placeholder="Search by name, email, or phone..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="search-input"
                    />
                </div>
                 <table className="transactions-table">
                    <thead>
                        <tr><th>Name</th><th>Contact</th><th>Type</th><th>Date Added</th><th>Actions</th></tr>
                    </thead>
                    <tbody>
                        {filteredCustomers.map(customer => (
                            <tr key={customer.id}>
                                <td>{customer.name}</td>
                                <td>{customer.email}<br/>{customer.phone}</td>
                                <td>{customer.type}</td>
                                <td>{formatDate(customer.dateAdded)}</td>
                                <td>
                                    <button className="btn-secondary btn-sm" onClick={() => setSelectedCustomer(customer)}>
                                        <Icon name="eye" /> View Details
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                 </table>
            </div>
        </>
    );
};

const InvoicesPage = () => {
    const { invoices, customers } = useData();

    const handlePrint = (invoice) => {
        const customer = customers.find(c => c.id === invoice.customerId);
        if (!customer) return;
        const printContainer = document.getElementById('print-container');
        if (!printContainer) return;

        const printRoot = ReactDOM.createRoot(printContainer);
        printRoot.render(<InvoicePrintTemplate invoice={invoice} customer={customer} />);

        setTimeout(() => {
            window.print();
            printRoot.unmount();
        }, 250);
    };

    const handleEmail = (invoice) => {
        const customer = customers.find(c => c.id === invoice.customerId);
        if (!customer) return;
        const subject = `Invoice ${invoice.id} from Nerho.com`;
        const body = `Dear ${customer.name},\n\nPlease find your invoice details below.\nTotal Amount: ${formatNaira(invoice.amount)}\nDue Date: ${formatDate(invoice.dueDate)}\n\nThank you for your business!\n\nBest regards,\nNerho.com Sales Team`;
        window.location.href = `mailto:${customer.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    };

    const handleSms = (invoice) => {
        const customer = customers.find(c => c.id === invoice.customerId);
        if (!customer) return;
        const message = `Hi ${customer.name}, your invoice ${invoice.id} for ${formatNaira(invoice.amount)} is ready. Due: ${formatDate(invoice.dueDate)}. Thanks, Nerho.com`;
        window.location.href = `sms:${customer.phone}?body=${encodeURIComponent(message)}`;
    };

    return (
        <>
            <div className="d-flex justify-content-between align-items-start" style={{ marginBottom: '1rem' }}>
                <h1>Invoices</h1>
                <button className="btn-primary"><Icon name="plus" /> New Invoice</button>
            </div>
            <div className="card">
                <table className="transactions-table">
                    <thead>
                        <tr>
                            <th>Invoice ID</th>
                            <th>Customer</th>
                            <th>Issue Date</th>
                            <th>Due Date</th>
                            <th>Amount</th>
                            <th>Status</th>
                            <th style={{ textAlign: 'center' }}>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {invoices.map(invoice => {
                            const customer = customers.find(c => c.id === invoice.customerId);
                            return (
                                <tr key={invoice.id}>
                                    <td>{invoice.id}</td>
                                    <td>{customer ? customer.name : 'N/A'}</td>
                                    <td>{formatDate(invoice.issueDate)}</td>
                                    <td>{formatDate(invoice.dueDate)}</td>
                                    <td>{formatNaira(invoice.amount)}</td>
                                    <td><span className={`status status-${invoice.status.toLowerCase()}`}>{invoice.status}</span></td>
                                    <td>
                                        <div className="action-buttons-group">
                                            <button className="btn-icon" title="Print Invoice" onClick={() => handlePrint(invoice)}><Icon name="printer" /></button>
                                            <button className="btn-icon" title="Email Invoice" onClick={() => handleEmail(invoice)}><Icon name="mail" /></button>
                                            <button className="btn-icon" title="SMS Invoice" onClick={() => handleSms(invoice)}><Icon name="message-square" /></button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </>
    );
};


const HelpPage = () => {
    const [query, setQuery] = useState('');
    const [response, setResponse] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const { showNotification } = useContext(NotificationContext);

    const handleSearch = async (e) => {
        e.preventDefault();
        if (!query.trim()) return;
        setIsLoading(true);
        setResponse('');
        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
            // Fix: Use the correct generateContent method and handle the response correctly.
            const result: GenerateContentResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: `You are an expert documentation writer for an internal business management app called "Nerho Internal App". Answer the following question about how to use the app clearly and concisely. Use markdown for formatting. Question: "${query}"`,
            });
            // Fix: Access the generated text directly from the 'text' property of the response.
            setResponse(result.text);
        } catch (error) {
            console.error("Error fetching from Gemini API:", error);
            showNotification('error', 'Failed to get help from AI assistant.');
            setResponse('Sorry, I am unable to answer your question at this time.');
        } finally {
            setIsLoading(false);
        }
    };
    
    return (
        <>
            <h1>Help & Support</h1>
            <p>Have a question about the app? Ask our AI assistant.</p>
            <div className="card" style={{marginTop: '2rem'}}>
                <form onSubmit={handleSearch}>
                    <div className="search-bar">
                        <Icon name="search" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="e.g., How do I add a new product?"
                            disabled={isLoading}
                        />
                         <button type="submit" className="btn-primary" disabled={isLoading}>{isLoading ? 'Searching...' : 'Ask'}</button>
                    </div>
                </form>

                <div className="search-results-container">
                    {isLoading && <p>Thinking...</p>}
                    {response ? (
                        <div className="search-results" dangerouslySetInnerHTML={{ __html: marked.parse(response) }}></div>
                    ) : (
                        !isLoading && <div className="search-results-placeholder">Your answer will appear here.</div>
                    )}
                </div>
            </div>
        </>
    );
};

const SettingsPage = () => {
    const { inventory, customers, suppliers, setInventory, setCustomers, setSuppliers, users, updateUser } = useData();
    const { user, logout } = useAuth();
    const { showNotification } = useContext(NotificationContext);

    const [passwordData, setPasswordData] = useState({ current: '', new: '', confirm: '' });
    const fileInputRefs = {
        inventory: useRef(null),
        customers: useRef(null),
        suppliers: useRef(null),
    };

    const handleFileImport = (dataType, file) => {
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const text = e.target.result;
                const parsedData = parseCSV(text as string);
                if (!parsedData || parsedData.length === 0) {
                    showNotification('error', `Could not parse ${dataType} file or file is empty.`);
                    return;
                }
                
                // Basic validation: Check if essential headers exist
                const requiredHeaders = {
                    inventory: ['id', 'name', 'sellingPrice'],
                    customers: ['id', 'name', 'email', 'phone'],
                    suppliers: ['id', 'name', 'contact'],
                };

                const headers = Object.keys(parsedData[0]);
                const missingHeaders = requiredHeaders[dataType].filter(h => !headers.includes(h));

                if (missingHeaders.length > 0) {
                    showNotification('error', `Import failed. Missing columns: ${missingHeaders.join(', ')}`);
                    return;
                }

                switch (dataType) {
                    case 'inventory': setInventory(parsedData); break;
                    case 'customers': setCustomers(parsedData); break;
                    case 'suppliers': setSuppliers(parsedData); break;
                }
                showNotification('success', `${dataType.charAt(0).toUpperCase() + dataType.slice(1)} data imported successfully.`);
            } catch (error) {
                showNotification('error', `Failed to import ${dataType}: ${error.message}`);
            } finally {
                 // Reset file input
                if (fileInputRefs[dataType].current) {
                    fileInputRefs[dataType].current.value = "";
                }
            }
        };
        reader.readAsText(file);
    };

    const handlePasswordChange = (e) => {
        e.preventDefault();
        const currentUser = users.find(u => u.id === user.id);

        if (passwordData.current !== currentUser.password) {
            showNotification('error', 'Incorrect current password.');
            return;
        }
        if (passwordData.new.length < 8) {
             showNotification('error', 'New password must be at least 8 characters long.');
             return;
        }
        if (passwordData.new !== passwordData.confirm) {
            showNotification('error', 'New passwords do not match.');
            return;
        }

        updateUser({ ...currentUser, password: passwordData.new });
        showNotification('success', 'Password updated successfully. You will be logged out for security.');
        setPasswordData({ current: '', new: '', confirm: '' });
        setTimeout(logout, 2000);
    };

    const dataSections = [
        { title: 'Inventory Data', data: inventory, templateHeaders: ['id', 'name', 'category', 'subcategory', 'quantity', 'reorderLevel', 'costPrice', 'sellingPrice', 'discount', 'dateAdded', 'condition', 'notes'], onImport: (file) => handleFileImport('inventory', file), fileRef: fileInputRefs.inventory },
        { title: 'Customer Data', data: customers, templateHeaders: ['id', 'name', 'email', 'phone', 'address', 'dateAdded', 'type'], onImport: (file) => handleFileImport('customers', file), fileRef: fileInputRefs.customers },
        { title: 'Supplier Data', data: suppliers, templateHeaders: ['id', 'name', 'contact', 'phone', 'category'], onImport: (file) => handleFileImport('suppliers', file), fileRef: fileInputRefs.suppliers },
    ];
    
    return (
        <>
            <h1>Settings</h1>
            <div className="card" style={{marginTop: '2rem'}}>
                <h3>Data Management</h3>
                <p>Import and export your business data. Download the templates to ensure correct formatting.</p>
                <div className="settings-grid">
                    {dataSections.map(section => (
                        <div key={section.title} className="import-card">
                            <h4>{section.title}</h4>
                            <div className="import-actions">
                                <input
                                    type="file"
                                    accept=".csv"
                                    style={{ display: 'none' }}
                                    ref={section.fileRef}
                                    onChange={(e) => section.onImport(e.target.files[0])}
                                    id={`import-${section.title.toLowerCase().replace(' ', '-')}`}
                                />
                                <label htmlFor={`import-${section.title.toLowerCase().replace(' ', '-')}`} className="btn-secondary">
                                    <Icon name="upload" /> Import CSV
                                </label>
                                <button className="btn-secondary" onClick={() => exportToCsv(`${section.title.toLowerCase().replace(' ', '_')}.csv`, section.data)}>
                                    <Icon name="download" /> Export CSV
                                </button>
                                <button className="btn-secondary" onClick={() => exportCsvTemplate(`${section.title.toLowerCase().replace(' ', '_')}_template.csv`, section.templateHeaders)}>
                                    <Icon name="file-text" /> Template
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="card">
                <h3>Account Security</h3>
                <form onSubmit={handlePasswordChange} className="modal-form" style={{maxWidth: '500px'}}>
                    <div className="form-group">
                        <label htmlFor="current-password">Current Password</label>
                        <input id="current-password" type="password" value={passwordData.current} onChange={e => setPasswordData({...passwordData, current: e.target.value})} required />
                    </div>
                     <div className="form-group">
                        <label htmlFor="new-password">New Password</label>
                        <input id="new-password" type="password" value={passwordData.new} onChange={e => setPasswordData({...passwordData, new: e.target.value})} required />
                    </div>
                     <div className="form-group">
                        <label htmlFor="confirm-password">Confirm New Password</label>
                        <input id="confirm-password" type="password" value={passwordData.confirm} onChange={e => setPasswordData({...passwordData, confirm: e.target.value})} required />
                    </div>
                    <div className="modal-actions" style={{borderTop: 'none', paddingTop: 0}}>
                        <button type="submit" className="btn-primary"><Icon name="save" /> Update Password</button>
                    </div>
                </form>
            </div>
        </>
    );
};

// --- RENDERERS & PROVIDERS ---
const InvoicePrintTemplate = ({ invoice, customer }) => {
    const subtotal = invoice.items.reduce((acc, item) => acc + (item.qty * item.price), 0);
    const totalDiscount = invoice.items.reduce((acc, item) => acc + (item.qty * item.price * (item.discount / 100)), 0);
    const total = invoice.amount;

    return (
        <div className="invoice-template">
            <header className="invoice-header">
                <div className="invoice-header-left">
                    <h2>Nerho.com</h2>
                    <div>123 Solar Avenue, Abuja, Nigeria</div>
                    <div>sales@nerho.com</div>
                    <div>+234 800 000 0000</div>
                </div>
                <div className="invoice-header-right">
                    <div><strong>Invoice #:</strong> {invoice.id}</div>
                    <div><strong>Issued:</strong> {formatDate(invoice.issueDate)}</div>
                    <div><strong>Due:</strong> {formatDate(invoice.dueDate)}</div>
                </div>
            </header>

            <section className="invoice-details">
                <div className="invoice-details-left">
                    <strong>Bill To:</strong>
                    <p>
                        {customer.name}<br />
                        {customer.address}<br />
                        {customer.email}
                    </p>
                </div>
            </section>

            <table className="invoice-table">
                <thead>
                    <tr className="heading">
                        <th>Item</th>
                        <th className="align-right">Qty</th>
                        <th className="align-right">Price</th>
                        <th className="align-right">Total</th>
                    </tr>
                </thead>
                <tbody>
                    {invoice.items.map((item, index) => (
                        <tr className="item" key={index}>
                            <td>{item.name} {item.discount > 0 && `(${item.discount}% off)`}</td>
                            <td className="align-right">{item.qty}</td>
                            <td className="align-right">{formatNaira(item.price)}</td>
                            <td className="align-right">{formatNaira(item.qty * item.price * (1 - item.discount / 100))}</td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr className="total">
                        <td colSpan="3" className="align-right"><strong>Subtotal</strong></td>
                        <td className="align-right">{formatNaira(subtotal)}</td>
                    </tr>
                    {totalDiscount > 0 && (
                         <tr className="total">
                            <td colSpan="3" className="align-right"><strong>Discount</strong></td>
                            <td className="align-right">{formatNaira(totalDiscount)}</td>
                        </tr>
                    )}
                     <tr className="total grand-total">
                        <td colSpan="3" className="align-right"><strong>Total Due</strong></td>
                        <td className="align-right"><strong>{formatNaira(total)}</strong></td>
                    </tr>
                </tfoot>
            </table>
            <footer className="invoice-footer">
                <p>Thank you for your business!</p>
            </footer>
        </div>
    );
};

// Fix: The 'children' prop was made optional to resolve a series of TypeScript errors.
const NotificationProvider = ({ children }: {children?: React.ReactNode}) => {
    const { notifications, showNotification, removeNotification } = useNotifications();
    return (
        <NotificationContext.Provider value={{ showNotification }}>
            {children}
            <div className="notification-container">
                {notifications.map(({ id, type, message }) => (
                    <div key={id} className={`toast toast-${type}`}>
                        <div className="toast-icon"><Icon name={type === 'success' ? 'check-circle' : type === 'error' ? 'x-circle' : 'info'} /></div>
                        <div className="toast-message">{message}</div>
                        <button onClick={() => removeNotification(id)} className="toast-close">&times;</button>
                    </div>
                ))}
            </div>
        </NotificationContext.Provider>
    );
};

// Fix: The 'children' prop was made optional to resolve a series of TypeScript errors.
const AuthProvider = ({ children }: { children?: React.ReactNode}) => {
    const [user, setUser] = useLocalStorage('authUser', null);
    const { users, updateUser } = useData(); // Get data context to find users

    const login = (username, password) => {
        const foundUser = users.find(u => u.username === username && u.password === password);
        if (foundUser) {
            setUser(foundUser);
            return true;
        }
        return false;
    };

    const logout = () => {
        setUser(null);
    };
    
    // Wrapper to update password and the user in context simultaneously
    const updatePassword = (newPassword) => {
        if (!user) return false;
        const updatedUser = { ...user, password: newPassword };
        const success = updateUser(updatedUser);
        if (success) {
            setUser(updatedUser);
            return true;
        }
        return false;
    };

    return (
        <AuthContext.Provider value={{ user, login, logout, updatePassword }}>
            {user ? children : <LoginPage />}
        </AuthContext.Provider>
    );
};

const LoginPage = () => {
    const { login } = useAuth();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');

    const handleSubmit = (e) => {
        e.preventDefault();
        setError('');
        if (!login(username, password)) {
            setError('Invalid username or password.');
        }
    };
    
    useFeather();
    
    return (
        <div className="login-container">
            <div className="login-box">
                <div className="login-header">
                    <Icon name="zap" size="28" />
                    <h1>Nerho.com</h1>
                </div>
                <form onSubmit={handleSubmit} className="login-form">
                    <div className="form-group">
                        <label htmlFor="username">Username</label>
                        <input id="username" type="text" value={username} onChange={e => setUsername(e.target.value)} required />
                    </div>
                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input id="password" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
                    </div>
                    {error && <p style={{color: 'var(--status-error)'}}>{error}</p>}
                    <button type="submit" className="btn-primary">Sign In</button>
                </form>
            </div>
        </div>
    );
};


// Fix: The 'children' prop was made optional to resolve a series of TypeScript errors.
const DataProvider = ({ children }: { children?: React.ReactNode}) => {
    const [inventory, setInventory] = useLocalStorage('app_inventory', initialInventory);
    const [suppliers, setSuppliers] = useLocalStorage('app_suppliers', initialSuppliers);
    const [stockInvoices, setStockInvoices] = useLocalStorage('app_stock_invoices', initialStockInvoices);
    const [salesReps] = useLocalStorage('app_sales_reps', initialSalesReps);
    const [referralAgents] = useLocalStorage('app_referral_agents', initialReferralAgents);
    const [salesLog, setSalesLog] = useLocalStorage('app_sales_log', initialSalesLog);
    const [invoices, setInvoices] = useLocalStorage('app_invoices', initialInvoices);
    const [returns, setReturns] = useLocalStorage('app_returns', initialReturns);
    const [productLedger, setProductLedger] = useLocalStorage('app_product_ledger', initialProductLedger);
    const [customers, setCustomers] = useLocalStorage('app_customers', initialCustomers);
    const [leads, setLeads] = useLocalStorage('app_leads', initialLeads);
    const [technicians, setTechnicians] = useLocalStorage('app_technicians', initialTechnicians);
    const [services, setServices] = useLocalStorage('app_services', initialServices);
    const [customerLogs, setCustomerLogs] = useLocalStorage('app_customer_logs', initialCustomerLogs);
    const [users, setUsers] = useLocalStorage('app_users', mockUsers);

    const addProduct = (product) => setInventory(prev => [...prev, product]);
    const addStockInvoice = (invoice) => setStockInvoices(prev => [...prev, invoice]);
    const addCustomerLog = (log) => setCustomerLogs(prev => [...prev, log]);
    const updateUser = (updatedUser) => {
        setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
        return true;
    };
    
    const value = {
        inventory, setInventory,
        suppliers, setSuppliers,
        stockInvoices, addStockInvoice,
        salesReps,
        referralAgents,
        salesLog,
        invoices,
        returns,
        productLedger,
        customers, setCustomers,
        leads,
        technicians,
        services,
        customerLogs, addCustomerLog,
        users, updateUser
    };

    return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
};

const App = () => {
    const [activePage, setActivePage] = useState('dashboard');
    const [isSidebarCollapsed, setSidebarCollapsed] = useState(window.innerWidth < 992);
    const { date, timeString } = useClock();
    const { user, logout } = useAuth();
    
    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth < 992) {
                setSidebarCollapsed(true);
            }
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const navItems = [
        { id: 'dashboard', label: 'Dashboard', icon: 'home' },
        { id: 'inventory', label: 'Inventory', icon: 'package' },
        { id: 'invoices', label: 'Invoices', icon: 'file-text' },
        { id: 'customers', label: 'Customers', icon: 'users' },
        { id: 'reports', label: 'Reports', icon: 'bar-chart-2' },
        { id: 'settings', label: 'Settings', icon: 'settings'},
        { id: 'help', label: 'Help', icon: 'help-circle' },
    ];
    
    const renderPage = () => {
        switch (activePage) {
            case 'dashboard': return <Dashboard />;
            case 'inventory': return <InventoryPage />;
            case 'customers': return <CustomersPage />;
            case 'invoices': return <InvoicesPage />;
            case 'help': return <HelpPage />;
            case 'settings': return <SettingsPage />;
            default: return <div>Coming Soon</div>;
        }
    };
    
    const toggleSidebar = () => setSidebarCollapsed(!isSidebarCollapsed);
    const isMobileView = window.innerWidth < 992;
    
    return (
        <div className={`app-container ${isSidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
            {isMobileView && !isSidebarCollapsed && <div className="mobile-overlay" onClick={toggleSidebar}></div>}
            <aside className="sidebar">
                <div className="sidebar-header">
                    <Icon name="zap" />
                    <h1>Nerho.com</h1>
                </div>
                <ul className="sidebar-nav">
                    {navItems.map(item => (
                         <li key={item.id} className={`nav-item ${activePage === item.id ? 'active' : ''}`}>
                             <a href="#" onClick={(e) => { e.preventDefault(); setActivePage(item.id); if (isMobileView) toggleSidebar(); }}>
                                 <Icon name={item.icon} />
                                 <span>{item.label}</span>
                             </a>
                         </li>
                    ))}
                </ul>
                <div className="sidebar-footer">
                    &copy; 2024 Nerho.com
                </div>
            </aside>
            <main className="main-content">
                <header className="main-app-header">
                    <div className="header-left-items">
                         <button className="sidebar-toggle" onClick={toggleSidebar}>
                            <Icon name={isSidebarCollapsed ? "menu" : "x"} />
                        </button>
                        <div className="clock-display">
                            <span className="clock-date">{date}</span>
                            <span className="clock-time">{timeString}</span>
                        </div>
                    </div>
                    <div className="header-right-items">
                         <div className="user-profile">
                             <span className="username">{user?.name || 'User'}</span>
                             <button className="btn-secondary btn-sm" onClick={logout}><Icon name="log-out" /> Logout</button>
                         </div>
                    </div>
                </header>
                {renderPage()}
            </main>
            {/* Hidden container for printing */}
            <div id="print-container"></div>
        </div>
    );
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
    <React.StrictMode>
        <NotificationProvider>
            <DataProvider>
                <AuthProvider>
                    <App />
                </AuthProvider>
            </DataProvider>
        </NotificationProvider>
    </React.StrictMode>
);