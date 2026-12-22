"use client";

import { useState, useEffect, useMemo } from "react";

// 🔧 دالة معالجة الأحرف العربية (نفس الكاشير)
const normalizeArabic = (text) => {
  if (!text) return '';
  return text
    .replace(/[أإآ]/g, 'ا')
    .replace(/[ى]/g, 'ي')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ء')
    .replace(/[ة]/g, 'ه')  // تاء مربوطة → هاء
    .replace(/[\u064B-\u065F]/g, ''); // إزالة التشكيل
};

const parsePriceValue = (value) => {
  if (value === null || value === undefined || value === '') return 0;

  const cleaned = String(value)
    .replace(/,/g, '')
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1');

  const numeric = Number(cleaned);
  return Number.isFinite(numeric) ? numeric : 0;
};

const getProductSellPrice = (product) => {
  if (!product) return 0;

  const basePrice = product.sale_price || product.price || product.regular_price || 0;
  return parsePriceValue(basePrice);
};

const getProductStockQuantity = (product) => {
  if (!product) return 0;

  if (product.type === 'variable' && Array.isArray(product.variations)) {
    const variationsTotal = product.variations.reduce((sum, variation) => {
      if (!variation || typeof variation.stock_quantity === 'undefined' || variation.stock_quantity === null) {
        return sum;
      }

      const qty = Number(variation.stock_quantity) || 0;
      return sum + qty;
    }, 0);

    if (variationsTotal > 0) return variationsTotal;
  }

  return Number(product.stock_quantity || 0);
};

const formatInventoryCurrency = (value) => (
  value === null || value === undefined
    ? '—'
    : `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`
);

const getPurchasePriceValue = (product, fallbackPurchasePrices = new Map()) => {
  if (!product) return 0;

  const metadataPrice = product.meta_data?.find(meta =>
    meta.key === 'purchase_price' || meta.key === '_purchase_price'
  )?.value;
  const directPrice = parsePriceValue(product.purchase_price ?? metadataPrice);
  if (directPrice > 0) return directPrice;

  return parsePriceValue(fallbackPurchasePrices.get(String(product.id ?? product.wooProductId)));
};

const getVariationLabel = (variation) => {
  const attributes = Array.isArray(variation?.attributes)
    ? variation.attributes
        .map(attribute => attribute.option || attribute.name || '')
        .filter(Boolean)
        .join(' - ')
    : '';
  return attributes || variation?.name || variation?.sku || '';
};

const calculateProductsInventoryValue = (productList = []) => {
  return productList.reduce((total, product) => {
    const quantity = getProductStockQuantity(product);

    if (quantity <= 0) return total;

    const unitPrice = getProductSellPrice(product);
    return total + (unitPrice * quantity);
  }, 0);
};

const calculateProductsInventoryProfit = (productList = [], purchasePrices = new Map()) => {
  let total = 0;
  let stockQuantity = 0;
  let missingPurchasePriceCount = 0;
  let purchasePriceLookupErrorCount = 0;
  let missingSellingPriceCount = 0;
  const reportRows = [];

  productList.forEach(product => {
    const purchasePrice = parsePriceValue(product.purchase_price) ||
      purchasePrices.get(String(product.id));
    const variations = product.type === 'variable' && Array.isArray(product.variations)
      ? product.variations
      : [];
    const variationStockLines = variations.map(variation => ({
          quantity: Number(variation.stock_quantity) || 0,
          sellingPrice: parsePriceValue(
            variation.sale_price || variation.price || variation.regular_price
          )
        }));
    const hasVariationStock = variationStockLines.some(line => line.quantity > 0);
    const stockLines = hasVariationStock
      ? variationStockLines
      : [{
          quantity: getProductStockQuantity(product),
          sellingPrice: getProductSellPrice(product)
        }];

    const availableLines = stockLines.filter(line => line.quantity > 0);
    if (availableLines.length === 0) {
      reportRows.push({
        id: product.id,
        name: product.name || 'منتج بدون اسم',
        sku: product.sku || '',
        stockQuantity: 0,
        accountedQuantity: 0,
        averageSellingPrice: 0,
        purchasePrice: purchasePrice || null,
        salesValue: 0,
        costValue: 0,
        profit: 0,
        status: 'no-stock'
      });
      return;
    }

    const sellableLines = availableLines.filter(line => line.sellingPrice > 0);
    const productStockQuantity = availableLines.reduce((sum, line) => sum + line.quantity, 0);
    const accountedQuantity = sellableLines.reduce((sum, line) => sum + line.quantity, 0);
    const salesValue = sellableLines.reduce((sum, line) => sum + line.sellingPrice * line.quantity, 0);
    let productProfit = null;
    let costValue = null;
    let status = 'included';

    if (!purchasePrice || purchasePrice <= 0) {
      missingPurchasePriceCount++;
      if (product.purchase_price_lookup_error) purchasePriceLookupErrorCount++;
      status = product.purchase_price_lookup_error ? 'lookup-error' : 'missing-cost';
    } else {
      availableLines.forEach(line => {
        if (line.sellingPrice <= 0) {
          missingSellingPriceCount++;
          return;
        }
        total += (line.sellingPrice - purchasePrice) * line.quantity;
        stockQuantity += line.quantity;
      });
      costValue = accountedQuantity * purchasePrice;
      productProfit = salesValue - costValue;
      if (accountedQuantity < productStockQuantity) {
        status = 'missing-selling-price';
      }
    }

    reportRows.push({
      id: product.id,
      name: product.name || 'منتج بدون اسم',
      sku: product.sku || '',
      stockQuantity: productStockQuantity,
      accountedQuantity,
      averageSellingPrice: accountedQuantity > 0 ? salesValue / accountedQuantity : null,
      purchasePrice: purchasePrice || null,
      salesValue,
      costValue,
      profit: productProfit,
      status
    });
  });

  return {
    total,
    stockQuantity,
    missingPurchasePriceCount,
    purchasePriceLookupErrorCount,
    missingSellingPriceCount,
    reportRows
  };
};
import ProductFormModal from "@/components/ProductFormModal";
import BulkUploadModal from "@/components/BulkUploadModal";
import InvoiceUploadModal from "@/components/InvoiceUploadModal";
import BundleLinkModal from "@/components/BundleLinkModal";
import Link from "next/link";
import { productsCacheStorage } from "@/app/lib/localforage";
import { warehouseStorage } from "@/app/lib/warehouse-storage";
import { getVendorLogo } from "@/app/lib/vendor-constants";
import usePOSStore from "@/app/stores/pos-store";

// Simple in-module dedupe to prevent duplicate network calls (e.g., React StrictMode double-mount in dev)
let __products_fetch_in_flight = false;

// Toast Component
function Toast({ message, type, onClose }) {
  return (
    <div
      className={`fixed px-5 py-3 rounded-xl shadow-2xl text-white z-[100000000000] transition-all animate-slideUp backdrop-blur-sm font-semibold flex items-center gap-3 ${
        type === "success"
          ? "bg-gradient-to-r from-green-500 to-green-600 bottom-5 left-1/2 -translate-x-1/2"
          : "bg-gradient-to-r from-red-500 to-red-600 top-12 left-1/2 -translate-x-1/2"
      }`}
    >
      <span className="text-xl">{type === "success" ? "✓" : "⚠️"}</span>
      <span>{message}</span>
      <button 
        className="ml-2 hover:bg-white/20 rounded-full w-6 h-6 flex items-center justify-center transition-all" 
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}

// Skeleton Loader
function SkeletonCard() {
  return (
    <div className="bg-white rounded-xl shadow-sm p-0 flex flex-col animate-pulse border border-gray-100 overflow-hidden">
      <div className="bg-gradient-to-br from-gray-200 to-gray-300 h-44 w-full" />
      <div className="p-3 space-y-2">
        <div className="bg-gray-200 h-4 w-full rounded" />
        <div className="bg-gray-200 h-4 w-3/4 rounded" />
        <div className="bg-gray-200 h-6 w-1/2 rounded mt-3" />
        <div className="flex gap-2 mt-3">
          <div className="bg-gray-200 h-8 flex-1 rounded-lg" />
          <div className="bg-gray-200 h-8 flex-1 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

// Modal تكبير الصورة
function ImageModal({ src, onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fadeIn"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-4 left-4 bg-white/10 hover:bg-white/20 text-white rounded-full w-10 h-10 flex items-center justify-center text-2xl font-bold backdrop-blur-md transition-all z-10"
      >
        ×
      </button>
      <img
        src={src}
        alt="product"
        className="max-h-[90vh] max-w-[90vw] rounded-xl shadow-2xl animate-scaleIn"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

// Main Products Page
export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [loading, setLoading] = useState(true); // 🔥 Start true للتحميل الأولي
  const [searching, setSearching] = useState(false); // 🔍 Loading للبحث
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [perPage, setPerPage] = useState(100);
  const [updating, setUpdating] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterImages, setFilterImages] = useState("all"); // all, no-images, no-images-with-stock, no-images-out-of-stock
  const [toast, setToast] = useState(null);
  const [imageModal, setImageModal] = useState(null);
  const [initialized, setInitialized] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [showInvoiceUpload, setShowInvoiceUpload] = useState(false);
  const [showProductLinks, setShowProductLinks] = useState(false);
  const [showBundleModal, setShowBundleModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [deletingProduct, setDeletingProduct] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [inventoryValue, setInventoryValue] = useState(null);
  const [inventoryProfit, setInventoryProfit] = useState(null);
  const [calculatingProfit, setCalculatingProfit] = useState(false);
  const [showInventoryProfitReport, setShowInventoryProfitReport] = useState(false);
  const [companyAuditReport, setCompanyAuditReport] = useState(null);
  const [showCompanyAuditReport, setShowCompanyAuditReport] = useState(false);
  const [loadingCompanyAudit, setLoadingCompanyAudit] = useState(false);
  const [localPurchasePriceIds, setLocalPurchasePriceIds] = useState(() => new Set());

  // Admin states
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [vendorsList, setVendorsList] = useState([]);
  const [selectedVendorId, setSelectedVendorId] = useState("");

  // Get vendor info for logo fallback
  const vendorInfo = usePOSStore((s) => s.vendorInfo);
  const vendorLogo = getVendorLogo(vendorInfo?.id);

  // Debounce state - يجب أن يكون قبل استخدامه في useMemo
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [searchRequestId, setSearchRequestId] = useState(0);
  const abortControllerRef = useState(() => ({ current: null }))[0];

  useEffect(() => {
    let cancelled = false;

    warehouseStorage.getAllProductsData()
      .then(localProducts => {
        if (cancelled) return;
        setLocalPurchasePriceIds(new Set(
          localProducts
            .filter(product => parsePriceValue(product.purchasePrice) > 0)
            .map(product => String(product.wooProductId))
        ));
      })
      .catch(() => {
        if (!cancelled) setLocalPurchasePriceIds(new Set());
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // 🔍 Frontend filtering - نظام بحث ذكي مع Scoring (نفس الكاشير)
  const filteredProducts = useMemo(() => {
    let filtered = products;

    // فلترة حسب الكاتجوري
    if (category && category !== 'all') {
      filtered = filtered.filter(product =>
        product.categories?.some(cat => cat.id === parseInt(category))
      );
    }

    // فلترة حسب الحالة
    if (filterStatus && filterStatus !== 'all') {
      filtered = filtered.filter(product => product.status === filterStatus);
    }

    if (filterImages === 'no-purchase-price') {
      filtered = filtered.filter(product => {
        const metadataPurchasePrice = product.meta_data?.find(meta =>
          meta.key === 'purchase_price' || meta.key === '_purchase_price'
        )?.value;
        const directPurchasePrice = parsePriceValue(product.purchase_price ?? metadataPurchasePrice);
        const variationPurchasePrice = product.type === 'variable' && Array.isArray(product.variations)
          ? product.variations.some(variation => {
              const variationMetadataPrice = variation.meta_data?.find(meta =>
                meta.key === 'purchase_price' || meta.key === '_purchase_price'
              )?.value;
              return parsePriceValue(variation.purchase_price ?? variationMetadataPrice) > 0;
            })
          : false;
        const hasLocalPurchasePrice = localPurchasePriceIds.has(String(product.id));

        return directPurchasePrice <= 0 && !variationPurchasePrice && !hasLocalPurchasePrice;
      });
    }

    if (filterImages === 'no-purchase-price-with-stock') {
      filtered = filtered.filter(product => {
        const metadataPurchasePrice = product.meta_data?.find(meta =>
          meta.key === 'purchase_price' || meta.key === '_purchase_price'
        )?.value;
        const parentPurchasePrice = parsePriceValue(product.purchase_price ?? metadataPurchasePrice);
        const hasLocalPurchasePrice = localPurchasePriceIds.has(String(product.id));
        const effectiveParentPurchasePrice = parentPurchasePrice > 0 || hasLocalPurchasePrice;

        if (getProductStockQuantity(product) <= 0) return false;

        if (product.type !== 'variable' || !Array.isArray(product.variations) || product.variations.length === 0) {
          return !effectiveParentPurchasePrice;
        }

        const stockedVariations = product.variations.filter(variation =>
          Number(variation.stock_quantity || 0) > 0
        );
        if (stockedVariations.length === 0) {
          return !effectiveParentPurchasePrice;
        }

        return stockedVariations.some(variation => {
          const variationMetadataPrice = variation.meta_data?.find(meta =>
            meta.key === 'purchase_price' || meta.key === '_purchase_price'
          )?.value;
          const variationPurchasePrice = parsePriceValue(
            variation.purchase_price ?? variationMetadataPrice
          );
          return !effectiveParentPurchasePrice && variationPurchasePrice <= 0;
        });
      });
    }

    // 🖼️ فلترة حسب الصور - المنتجات بدون صور
    if (
      filterImages !== 'all' &&
      filterImages !== 'no-purchase-price' &&
      filterImages !== 'no-purchase-price-with-stock'
    ) {
      filtered = filtered.filter(product => {
        // تحقق بس من صورة المنتج الأساسية (مش المتغيرات لأنها مش محملة في الليست)
        const hasNoImage = !product.images || 
                         product.images.length === 0 || 
                         !product.images[0]?.src || 
                         product.images[0].src === '';
        
        if (!hasNoImage) return false; // الفلترة تبدأ: يجب يكون بدون صورة
        
        // دلوقتي filterImages القيمة يعني نوع من بدون صور
        if (filterImages === 'no-images') {
          // بدون صور فقط (أي نوع)
          return true;
        }
        
        // لو كمان محتاج stock filter
        const stock = product.stock_quantity || 0;
        if (filterImages === 'no-images-with-stock') {
          return stock > 0; // بدون صور وفيه كمية
        }
        if (filterImages === 'no-images-out-of-stock') {
          return stock === 0; // بدون صور ونفذت الكمية
        }
        
        return true;
      });
      console.log(`🖼️ فلتر الصور (${filterImages}): وجدنا ${filtered.length} منتج`);
    }

    // فلترة حسب البحث - نسخة محسّنة مع Scoring والترتيب حسب الدقة + معالجة الأحرف العربية
    if (debouncedSearch.trim()) {
      const searchWords = normalizeArabic(debouncedSearch.toLowerCase().trim()).split(/\s+/);
      
      filtered = filtered
        .map(product => {
          const productName = normalizeArabic(product.name?.toLowerCase() || '');
          const productSku = normalizeArabic(product.sku?.toLowerCase() || '');
          const productBarcode = normalizeArabic(product.barcode?.toLowerCase() || '');
          const categoryNames = product.categories?.map(c => normalizeArabic(c.name?.toLowerCase() || '')).join(' ') || '';
          
          // أولاً: تحقق إن كل الكلمات موجودة (شرط أساسي)
          const allWordsMatch = searchWords.every(word =>
            productName.includes(word) || productSku.includes(word) || productBarcode.includes(word) || categoryNames.includes(word)
          );
          
          if (!allWordsMatch) {
            return null; // لو مش كل الكلمات موجودة، استبعد المنتج
          }
          
          // حساب Score للترتيب (بس للمنتجات اللي فيها كل الكلمات)
          let score = 0;
          
          searchWords.forEach(word => {
            // بحث في الاسم
            if (productName.includes(word)) {
              score += 10;
              // بونص لو الكلمة في البداية
              if (productName.startsWith(word)) score += 20;
            }
            
            // بحث في SKU (أولوية عالية)
            if (productSku.includes(word)) {
              score += 50;
              if (productSku === word) score += 100; // Match كامل
            }
            
            // بحث في الباركود (أولوية عالية جداً)
            if (productBarcode && productBarcode.includes(word)) {
              score += 200;
              if (productBarcode === word) score += 500; // Match كامل
            }
            
            // بحث في الكاتيجوري (أولوية متوسطة)
            if (categoryNames.includes(word)) {
              score += 5;
            }
          });
          
          // بونص إضافي لو كل الكلمات موجودة في الاسم لوحده
          const allWordsInName = searchWords.every(word => productName.includes(word));
          if (allWordsInName) score += 15;
          
          return { product, score };
        })
        .filter(item => item !== null) // استبعاد المنتجات المرفوضة
        .sort((a, b) => b.score - a.score) // ترتيب حسب الـ Score (الأعلى أولاً)
        .map(item => item.product); // استخراج المنتجات
    }

    return filtered;
  }, [products, category, filterStatus, filterImages, debouncedSearch, localPurchasePriceIds]);

  // 🔥 إضافة unique keys للمنتجات (مثل الكاشير تماماً)
  const productsWithUniqueKeys = useMemo(() => {
    // أولاً: de-duplication كامل بناءً على ID
    const seen = new Set();
    const uniqueProducts = [];
    
    filteredProducts.forEach((product, index) => {
      if (!seen.has(product.id)) {
        seen.add(product.id);
        uniqueProducts.push({
          ...product,
          uniqueKey: `prod_${product.id}_${index}` // استخدام index للتأكد من uniqueness
        });
      }
    });
    
    console.log(`🔍 Filtered: ${filteredProducts.length} products, Unique: ${uniqueProducts.length} products`);
    
    return uniqueProducts;
  }, [filteredProducts]);
  const inventoryProfitProductsKey = JSON.stringify(productsWithUniqueKeys.map(product => ({
    id: product.id,
    price: product.price,
    regular_price: product.regular_price,
    sale_price: product.sale_price,
    stock_quantity: product.stock_quantity,
    variations: product.variations?.map(variation => ({
      id: variation.id,
      price: variation.price,
      regular_price: variation.regular_price,
      sale_price: variation.sale_price,
      stock_quantity: variation.stock_quantity
    }))
  })));

  // ⏱️ Debouncing للبحث - تأخير 300ms بعد توقف الكتابة (نفس الكاشير)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Initial load only - تحميل كل المنتجات مرة واحدة
  useEffect(() => {
    if (!initialized) {
      // كشف الأدمن
      const roleMatch = document.cookie.match(/(?:^|;\s*)userRole=([^;]*)/);
      const isAdmin = roleMatch && roleMatch[1] === 'admin';
      setIsAdminUser(isAdmin);

      if (isAdmin) {
        // جلب قائمة التجار
        fetch('/api/vendors', { credentials: 'include' })
          .then(r => r.ok ? r.json() : { vendors: [] })
          .then(data => setVendorsList(data.vendors || []))
          .catch(() => {});
      }

      fetchProducts();
      setInitialized(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // إعادة تحميل المنتجات لما الأدمن يغير التاجر
  useEffect(() => {
    if (initialized) {
      setPage(1); // 🆕 إعادة تعيين الـ page للـ 1
      fetchProducts(true, selectedVendorId, 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVendorId]);

  // دالة تحميل الفئات من /api/categories
  const loadCategories = async () => {
    setCategoriesLoading(true);
    try {
      const res = await fetch('/api/categories', { credentials: 'include' });
      if (!res.ok) throw new Error('فشل تحميل التصنيفات');
      const data = await res.json();
      let categoriesArray = [];
      if (data && data.categories && Array.isArray(data.categories)) {
        categoriesArray = data.categories;
      } else if (Array.isArray(data)) {
        categoriesArray = data;
      } else {
        throw new Error('البيانات المستلمة غير صالحة');
      }
      setCategories(categoriesArray);
    } catch (error) {
      setCategories([]);
    } finally {
      setCategoriesLoading(false);
    }
  };

  // 🚀 تحميل كل المنتجات مرة واحدة (مثل الكاشير)
  const fetchProducts = async (forceRefresh = false, vendorId = "", pageNum = 1) => {
    if (__products_fetch_in_flight && !forceRefresh) {
      return;
    }
    __products_fetch_in_flight = true;
    try {
      // 🆕 Logic للـ pagination:
      // - لو vendorId موجود: حمل كل شيء بدون pagination (per_page عالي جداً)
      // - لو بدون vendorId: استخدم pagination (50 منتج في الصفحة)
      const isPaginationMode = !vendorId; // pagination فقط للكل
      const currentPerPage = isPaginationMode ? 50 : 500; // 500 = "كل شيء" بدون pagination فعلية
      
      // 🆕 عند استخدام vendor_id، لا نستخدم الـ cache (لأنها قد تكون من vendor سابق)
      if (!forceRefresh && !vendorId && pageNum === 1) {
        const cache = await productsCacheStorage.getCache();
        if (cache && cache.products && cache.products.length > 0) {
          setProducts(cache.products);
          setCategories(cache.categories || []);
          setTotalPages(cache.pagination?.totalPages || 1);
          setPage(1);
          setLoading(false);
          // تحقق من freshness
          const isStale = await productsCacheStorage.isCacheStale(3 * 60 * 1000);
          const cacheHasPurchasePrices = cache.products.every(product =>
            product.purchase_price_checked === true ||
            parsePriceValue(product.purchase_price) > 0
          );
          if (!isStale && cacheHasPurchasePrices) {
            __products_fetch_in_flight = false;
            return;
          }
          // الكاش قديم، استمر في التحميل في الخلفية
        } else {
          setLoading(true);
        }
      } else {
        setLoading(true);
      }
      
      // 🚀 استخدام Cashier API مع pagination عند الحاجة
      const timestamp = Date.now();
      const apiUrl = vendorId
        ? `/api/cashier/initial?all=true&vendor_id=${vendorId}&per_page=${currentPerPage}&page=1&_t=${timestamp}`
        : `/api/cashier/initial?all=true&per_page=${currentPerPage}&page=${pageNum}&_t=${timestamp}`;
      
      const res = await fetch(apiUrl, {
        credentials: "include",
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        }
      });
      
      if (!res.ok) throw new Error("فشل جلب المنتجات");
      const data = await res.json();
      
      // Cashier API بيرجع البيانات مباشرة بدون success flag
      const allProducts = data.products || [];
      const allCategories = data.categories || [];
      const pagination = data.pagination || {};
      
      // 🔥 إزالة المنتجات المكررة بناءً على ID
      const uniqueProducts = Array.from(
        new Map(allProducts.map(p => [p.id, p])).values()
      );
      
      console.log(`✅ تم تحميل ${allProducts.length} منتج (${uniqueProducts.length} منتج فريد)${vendorId ? ` للتاجر ${vendorId}` : ` - الصفحة ${pageNum}/${pagination.totalPages || 1}`}`);
      
      setProducts(uniqueProducts);
      setCategories(allCategories);
      setTotalPages(pagination.totalPages || 1);
      setPage(pageNum);
      
      // 💾 حفظ في الـ cache - 🆕 فقط لما تكون الصفحة الأولى وبدون vendor_id
      if (!vendorId && pageNum === 1) {
        await productsCacheStorage.saveCache(
            uniqueProducts,
            allCategories,
            { totalPages: pagination.totalPages || 1, total: pagination.total || uniqueProducts.length }
        );
      }

      setLoading(false);
    } catch (error) {
      console.error("فشل جلب المنتجات:", error);
      setToast({ message: "فشل تحميل المنتجات", type: "error" });
      setLoading(false);
    } finally {
      __products_fetch_in_flight = false;
    }
  };

  // دالة بتضيف المنتج الجديد على طول في الـ state والـ cache
  const handleAdded = async (newProduct) => {
    setProducts((prev) => [newProduct, ...prev]); // يضيفه أول القائمة
    await productsCacheStorage.addProductToCache(newProduct); // إضافة للـ cache
  };

  const handleUpdateProduct = async (updatedData) => {
    // 1) Optimistic UI update immediately (state + cache)
    const productId = updatedData.id;
    
    // 🔥 الحصول على المنتج الحالي من القائمة
    const currentProduct = products.find(p => p.id === productId);
    if (!currentProduct) return; // لو المنتج مش موجود
    
    const isManageStock = typeof updatedData.manage_stock !== 'undefined' ? !!updatedData.manage_stock : !!currentProduct?.manage_stock;
    const newQty = isManageStock ? Number(updatedData.stock_quantity ?? currentProduct?.stock_quantity ?? 0) : null;

    const optimisticUpdate = (p) => {
      if (p.id !== productId) return p;
      return {
        ...p,
        name: typeof updatedData.name !== 'undefined' ? updatedData.name : p.name,
        sku: typeof updatedData.sku !== 'undefined' ? updatedData.sku : p.sku,
        status: typeof updatedData.status !== 'undefined' ? updatedData.status : p.status,
        price: typeof updatedData.price !== 'undefined' ? updatedData.price : p.price,
        regular_price: typeof updatedData.price !== 'undefined' ? updatedData.price : p.regular_price,
        sale_price: typeof updatedData.sale_price !== 'undefined' ? (updatedData.sale_price || "") : p.sale_price,
        manage_stock: isManageStock,
        stock_quantity: isManageStock ? (newQty ?? 0) : p.stock_quantity,
        images: updatedData.imageUrl ? [{ src: updatedData.imageUrl }] : p.images,
      };
    };

    setProducts((prev) => prev.map(optimisticUpdate));
    
    // Update cache too
    await productsCacheStorage.updateProductInCache(productId, {
      name: updatedData.name,
      sku: updatedData.sku,
      status: updatedData.status,
      price: updatedData.price,
      regular_price: updatedData.price,
      sale_price: updatedData.sale_price,
      manage_stock: isManageStock,
      stock_quantity: isManageStock ? (newQty ?? 0) : undefined,
      images: updatedData.imageUrl ? [{ src: updatedData.imageUrl }] : undefined,
    });

    // Show lightweight toast
    setToast({ message: 'تم حفظ التعديل مؤقتًا وسيتم التحقق خلال 15 ثانية', type: 'success' });
    setTimeout(() => setToast(null), 2500);
    // Do not block UI
    setUpdating(false);

    // 2) Fire-and-forget remote PATCH
    (async () => {
      try {
        const res = await fetch("/api/products", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            ...updatedData,
            manage_stock: true // 🆕 تأكيد تفعيل إدارة المخزون
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setToast({ message: data?.error || data?.message || 'تعذر تحديث المنتج على الخادم، سيُعاد التحقق قريبًا', type: 'error' });
          setTimeout(() => setToast(null), 2500);
        } else {
          // 🆕 Re-fetch المنتج من السيرفر بعد نجاح التحديث
          try {
            const fetchRes = await fetch(`/api/products/${productId}`, {
              credentials: "include",
            });
            if (fetchRes.ok) {
              const fetchData = await fetchRes.json();
              const serverProduct = fetchData.product;
              
              // Update state with server data
              setProducts((prev) => prev.map((p) => 
                p.id === productId ? { ...p, ...serverProduct } : p
              ));
              
              // Update cache
              await productsCacheStorage.updateProductInCache(productId, serverProduct);
              
              setToast({ message: 'تم تحديث المنتج بنجاح ✓', type: 'success' });
              setTimeout(() => setToast(null), 2500);
            }
          } catch (fetchErr) {
            console.error('Failed to re-fetch product:', fetchErr);
          }
        }
      } catch (err) {
        setToast({ message: 'حدث خطأ أثناء تحديث الخادم، سيُعاد التحقق قريبًا', type: 'error' });
        setTimeout(() => setToast(null), 2500);
      }
    })();

    // 3) Delayed verification after 15s (like invoices)
    if (isManageStock) {
      setTimeout(async () => {
        try {
          const verifyRes = await fetch('/api/pos/verify-stock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ updates: [{ productId, expectedQuantity: Number(newQty ?? 0) }] })
          });
          const verifyData = await verifyRes.json();
          const result = Array.isArray(verifyData.results) ? verifyData.results.find(r => r.productId === productId) : null;
          if (result && result.body) {
            const serverQty = typeof result.body.stock_quantity !== 'undefined' ? Number(result.body.stock_quantity) : null;
            if (serverQty !== null && serverQty !== Number(newQty ?? 0)) {
              // Reconcile mismatch from server (state + cache)
              setProducts((prev) => prev.map((p) => p.id === productId ? { ...p, stock_quantity: serverQty } : p));
              await productsCacheStorage.updateProductInCache(productId, { stock_quantity: serverQty });
              setToast({ message: 'تمت مزامنة المخزون مع الخادم', type: 'success' });
              setTimeout(() => setToast(null), 2500);
            }
          }
        } catch (e) {
          // Silently handle verification error
        }
      }, 15000);
    }
  };

  // دالة حذف منتج
  const handleDeleteProduct = async (productId) => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || data?.message || 'فشل حذف المنتج');
      }

      // حذف من الـ state
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      
      // حذف من الـ cache
      await productsCacheStorage.removeProductFromCache(productId);
      
      setToast({ message: '✅ تم حذف المنتج بنجاح', type: 'success' });
      setTimeout(() => setToast(null), 3000);
      setDeletingProduct(null);
    } catch (error) {
      console.error('Error deleting product:', error);
      setToast({ message: `❌ ${error.message}`, type: 'error' });
      setTimeout(() => setToast(null), 3000);
    } finally {
      setDeleting(false);
    }
  };

  const nextPage = () => page < totalPages && setPage(page + 1);
  const prevPage = () => page > 1 && setPage(page - 1);

  const handleQuickAddSuccess = async (newProduct) => {
    // Add to state and cache
    setProducts((prev) => [newProduct, ...prev]);
    await productsCacheStorage.addProductToCache(newProduct);
  };

  const handleCalculateInventoryValue = () => {
    setInventoryValue({
      total: calculateProductsInventoryValue(filteredProducts),
      productCount: filteredProducts.length,
      availableProductCount: filteredProducts.filter(product => getProductStockQuantity(product) > 0).length,
    });
  };

  const handleCompanyAudit = async () => {
    setLoadingCompanyAudit(true);
    try {
      const localProducts = await warehouseStorage.getAllProductsData();
      const localPurchasePrices = new Map();
      localProducts.forEach(product => {
        const purchasePrice = parsePriceValue(product.purchasePrice);
        if (purchasePrice > 0) {
          localPurchasePrices.set(String(product.wooProductId), purchasePrice);
        }
      });

      const allProductsById = new Map(
        products.map(product => [String(product.id), product])
      );

      // الصفحة الحالية والبيانات الموجودة في state ليست طلبًا جديدًا للجرد.
      // أكمل فقط الصفحات الأخرى لو كانت الصفحة الحالية ضمن pagination.
      if (!selectedVendorId && totalPages > 1) {
        for (let missingPage = 1; missingPage <= totalPages; missingPage++) {
          if (missingPage === page) continue;

          const params = new URLSearchParams({
            all: 'false',
            per_page: '50',
            page: String(missingPage),
            _t: String(Date.now())
          });

          const response = await fetch(`/api/cashier/initial?${params.toString()}`, {
            credentials: 'include',
            cache: 'no-store'
          });
          if (!response.ok) throw new Error('تعذر جلب الصفحات المتبقية للجرد');

          const data = await response.json();
          const pageProducts = Array.isArray(data.products) ? data.products : [];
          pageProducts.forEach(product => allProductsById.set(String(product.id), product));
        }
      }

      const productsForAudit = [...allProductsById.values()];
      const reportRows = [];

      productsForAudit.forEach(product => {
        const parentPurchasePrice = getPurchasePriceValue(product, localPurchasePrices);
        const variations = product.type === 'variable' && Array.isArray(product.variations)
          ? product.variations
          : [];

        const buildRow = (item, isVariation = false) => {
          const variationPurchasePrice = isVariation
            ? parsePriceValue(item.purchase_price) ||
              parsePriceValue(item.meta_data?.find(meta =>
                meta.key === 'purchase_price' || meta.key === '_purchase_price'
              )?.value)
            : 0;
          const purchasePrice = variationPurchasePrice || parentPurchasePrice;
          const sellingPrice = parsePriceValue(
            item.sale_price || item.price || item.regular_price
          );
          const stockQuantity = Number(item.stock_quantity || 0);
          const salesValue = sellingPrice > 0 ? sellingPrice * stockQuantity : 0;
          const costValue = purchasePrice > 0 ? purchasePrice * stockQuantity : null;

          return {
            id: item.id || product.id,
            name: isVariation
              ? `${product.name || 'منتج'}${getVariationLabel(item) ? ` - ${getVariationLabel(item)}` : ''}`
              : product.name || 'منتج بدون اسم',
            image: isVariation
              ? (item.image?.src || item.image?.url || product.images?.[0]?.src || '')
              : (product.images?.[0]?.src || item.image?.src || item.image?.url || ''),
            sku: item.sku || product.sku || '',
            category: product.categories?.map(category => category.name).filter(Boolean).join('، ') || '—',
            status: product.status || '—',
            type: isVariation ? 'متغير' : (product.type || 'simple'),
            stockQuantity,
            sellingPrice,
            purchasePrice,
            salesValue,
            costValue,
            profit: purchasePrice > 0 && sellingPrice > 0 ? (sellingPrice - purchasePrice) * stockQuantity : null
          };
        };

        if (variations.length > 0) {
          variations.forEach(variation => {
            const row = buildRow(variation, true);
            if (row.stockQuantity > 0) reportRows.push(row);
          });
        } else {
          const row = buildRow(product);
          if (row.stockQuantity > 0) reportRows.push(row);
        }
      });

      const report = {
        generatedAt: new Date().toISOString(),
        rows: reportRows.sort((a, b) => a.name.localeCompare(b.name, 'ar')),
        productCount: allProductsById.size,
        rowCount: reportRows.length
      };
      setCompanyAuditReport(report);
      setShowCompanyAuditReport(true);
    } catch (error) {
      console.error('Error building company audit report:', error);
      setToast({ message: `❌ تعذر إنشاء تقرير جرد الشركة: ${error.message}`, type: 'error' });
      setTimeout(() => setToast(null), 5000);
    } finally {
      setLoadingCompanyAudit(false);
    }
  };

  const handleCalculateInventoryProfit = async () => {
    setCalculatingProfit(true);
    try {
      const productsToCalculate = productsWithUniqueKeys;
      const productsKey = inventoryProfitProductsKey;
      const localProducts = await warehouseStorage.getAllProductsData();
      const purchasePrices = new Map();
      localProducts.forEach(product => {
        const purchasePrice = parsePriceValue(product.purchasePrice);
        if (purchasePrice > 0) {
          purchasePrices.set(String(product.wooProductId), purchasePrice);
        }
      });

      const profit = calculateProductsInventoryProfit(productsToCalculate, purchasePrices);
      setInventoryProfit({
        ...profit,
        productsKey,
        productCount: productsToCalculate.length
      });
      setShowInventoryProfitReport(true);
    } catch (error) {
      console.error('Error calculating inventory profit:', error);
      setToast({ message: `❌ تعذر حساب الربح الإجمالي: ${error.message}`, type: 'error' });
      setTimeout(() => setToast(null), 5000);
    } finally {
      setCalculatingProfit(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <div className="p-4 sm:p-6 max-w-[1600px] mx-auto">
        {/* Header */}
        <div className="mb-6 bg-white rounded-xl shadow-sm p-4 sm:p-6 border border-gray-100">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-1">📦 إدارة المنتجات</h1>
              <p className="text-sm text-gray-500">
                {loading ? 'جاري التحميل...' : `${products.length} منتج في الصفحة الحالية`}
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:flex gap-2 flex-wrap">
              <button
                onClick={handleCompanyAudit}
                disabled={loadingCompanyAudit || loading}
                className="bg-gradient-to-r from-slate-700 to-gray-900 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-slate-800 hover:to-black transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                title="تقرير جرد شامل لكل المنتجات وأسعارها وأرباح المخزون"
              >
                <span className="text-lg">{loadingCompanyAudit ? '⏳' : '🧾'}</span>
                <span>{loadingCompanyAudit ? 'جاري تجهيز الجرد...' : 'جرد الشركة'}</span>
              </button>
              <button
                onClick={handleCalculateInventoryValue}
                className="bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-emerald-700 hover:to-teal-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm"
                title="حساب قيمة بيع كل المنتجات المتاحة في المخزون"
              >
                <span className="text-lg">💰</span>
                <span>حساب قيمة البيع</span>
              </button>
              <button
                onClick={handleCalculateInventoryProfit}
                disabled={calculatingProfit || loading || productsWithUniqueKeys.length === 0}
                className="bg-gradient-to-r from-amber-600 to-orange-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-amber-700 hover:to-orange-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                title="حساب ربح المخزون الظاهر بعد البحث والتصفية"
              >
                <span className="text-lg">{calculatingProfit ? '⏳' : '📈'}</span>
                <span>{calculatingProfit ? 'جاري الحساب...' : 'حساب الربح الإجمالي'}</span>
              </button>
              <button
                onClick={() => setShowBundleModal(true)}
                className="bg-gradient-to-r from-orange-600 to-red-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-orange-700 hover:to-red-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm"
                title="إنشاء حزمة منتجات أونلاين"
              >
                <span className="text-lg">🔗</span>
                <span className="hidden lg:inline">حزمة منتجات</span>
                <span className="lg:hidden">حزمة</span>
              </button>
              <button
                onClick={() => setShowInvoiceUpload(true)}
                className="bg-gradient-to-r from-purple-600 to-indigo-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-purple-700 hover:to-indigo-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm"
                title="رفع صورة فاتورة لاستخراج المنتجات تلقائياً بالذكاء الاصطناعي"
              >
                <span className="text-lg">📸</span>
                <span className="hidden lg:inline">رفع فاتورة</span>
                <span className="lg:hidden">فاتورة</span>
              </button>
              <button
                onClick={() => setShowQuickAdd(true)}
                className="bg-gradient-to-r from-green-600 to-emerald-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-green-700 hover:to-emerald-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm"
              >
                <span className="text-lg">➕</span>
                <span className="hidden lg:inline">إضافة منتج</span>
                <span className="lg:hidden">إضافة</span>
              </button>
              <Link
                href="/warehouse"
                className="bg-gradient-to-r from-purple-600 to-indigo-700 text-white px-3 sm:px-5 py-2.5 rounded-lg hover:from-purple-700 hover:to-indigo-800 transition-all shadow-md hover:shadow-lg font-semibold flex items-center justify-center gap-2 text-sm col-span-2 sm:col-span-1"
              >
                <span className="text-lg">📦</span>
                <span className="hidden lg:inline">إدارة المخزن</span>
                <span className="lg:hidden">مخزن</span>
              </Link>
            </div>
          </div>

          <div className="mb-6 bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
            <span className="font-semibold">💡 ملاحظة:</span> المنتجات الجديدة يتم إضافتها وإدارتها من خلال نظام المخزن.
          </div>
          {inventoryValue !== null && (
            <div className="mt-4 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-4 text-emerald-900 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-emerald-700 font-semibold">قيمة بيع المنتجات المفلترة</p>
                  <p className="text-2xl font-black text-emerald-800">{inventoryValue.total.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م</p>
                </div>
                <div className="text-sm text-emerald-700 bg-white/60 px-3 py-2 rounded-lg border border-emerald-200">
                  {inventoryValue.productCount} منتج مفلتر • {inventoryValue.availableProductCount} منتج متاح بالمخزون
                </div>
              </div>
            </div>
          )}
          {inventoryProfit !== null && inventoryProfit.productsKey === inventoryProfitProductsKey && (
            <div className="mt-4 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-xl p-4 text-amber-950 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="text-xs uppercase tracking-wide text-amber-800 font-semibold">
                    إجمالي ربح المخزون الظاهر
                  </p>
                  <p className="text-2xl font-black text-amber-900">
                    {inventoryProfit.total.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
                  </p>
                  <p className="text-xs text-amber-800 mt-1">
                    محسوب من (سعر البيع الحالي − سعر الشراء) × الكمية المتاحة
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="text-sm text-amber-900 bg-white/70 px-3 py-2 rounded-lg border border-amber-200">
                    {inventoryProfit.stockQuantity} قطعة من {inventoryProfit.productCount} منتج ظاهر
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowInventoryProfitReport(true)}
                    className="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors"
                  >
                    عرض التقرير التفصيلي
                  </button>
                </div>
              </div>
              {(inventoryProfit.missingPurchasePriceCount > 0 || inventoryProfit.missingSellingPriceCount > 0) && (
                <p className="mt-3 text-sm font-semibold text-amber-900">
                  تنبيه: لم يدخل في الحساب{' '}
                  {inventoryProfit.missingPurchasePriceCount > 0 &&
                    `${inventoryProfit.missingPurchasePriceCount} منتج بدون سعر شراء`}
                  {inventoryProfit.missingPurchasePriceCount > 0 && inventoryProfit.missingSellingPriceCount > 0 && '، '}
                  {inventoryProfit.missingSellingPriceCount > 0 &&
                    `${inventoryProfit.missingSellingPriceCount} صنف مخزون بدون سعر بيع`}
                  .
                </p>
              )}
              {inventoryProfit.purchasePriceLookupErrorCount > 0 && (
                <p className="mt-2 text-sm font-semibold text-red-700">
                  تعذر تحميل سعر الشراء من السحابة لـ {inventoryProfit.purchasePriceLookupErrorCount} منتج أثناء تحميل القائمة؛ حدّث المنتجات ثم أعد الحساب.
                </p>
              )}
            </div>
          )}
        </div>

        {showInventoryProfitReport && inventoryProfit !== null && inventoryProfit.productsKey === inventoryProfitProductsKey && (
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-5"
            onClick={() => setShowInventoryProfitReport(false)}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="inventory-profit-report-title"
              className="w-full max-w-7xl max-h-[95vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={event => event.stopPropagation()}
            >
              <header className="flex items-start justify-between gap-4 p-4 sm:p-6 border-b border-gray-200 bg-amber-50">
                <div>
                  <h2 id="inventory-profit-report-title" className="text-xl sm:text-2xl font-black text-gray-900">
                    تقرير ربح المخزون
                  </h2>
                  <p className="text-sm text-gray-600 mt-1">
                    تفاصيل المنتجات الظاهرة بعد البحث والتصفية
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInventoryProfitReport(false)}
                  aria-label="إغلاق التقرير"
                  className="shrink-0 w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 text-2xl leading-none"
                >
                  ×
                </button>
              </header>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 sm:px-6 border-b border-gray-100">
                <div className="rounded-xl bg-amber-50 p-3">
                  <p className="text-xs text-amber-800">إجمالي الربح</p>
                  <p className="font-black text-lg text-amber-900">{formatInventoryCurrency(inventoryProfit.total)}</p>
                </div>
                <div className="rounded-xl bg-blue-50 p-3">
                  <p className="text-xs text-blue-800">الكمية الداخلة في الحساب</p>
                  <p className="font-black text-lg text-blue-900">{inventoryProfit.stockQuantity} قطعة</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-xs text-gray-600">المنتجات في التقرير</p>
                  <p className="font-black text-lg text-gray-900">{inventoryProfit.reportRows.length} منتج</p>
                </div>
                <div className="rounded-xl bg-red-50 p-3">
                  <p className="text-xs text-red-700">منتجات لم تُحسب لنقص البيانات</p>
                  <p className="font-black text-lg text-red-800">
                    {inventoryProfit.reportRows.filter(row =>
                      row.status === 'missing-cost' ||
                      row.status === 'lookup-error' ||
                      row.status === 'missing-selling-price'
                    ).length}
                  </p>
                </div>
              </div>

              <div className="overflow-auto flex-1">
                <table className="min-w-[1050px] w-full text-sm text-right">
                  <thead className="sticky top-0 bg-gray-100 text-gray-700 z-10">
                    <tr>
                      <th className="px-4 py-3 font-bold">المنتج</th>
                      <th className="px-4 py-3 font-bold">الكمية</th>
                      <th className="px-4 py-3 font-bold">سعر البيع / قطعة</th>
                      <th className="px-4 py-3 font-bold">سعر الشراء / قطعة</th>
                      <th className="px-4 py-3 font-bold">إجمالي البيع المحتسب</th>
                      <th className="px-4 py-3 font-bold">إجمالي التكلفة</th>
                      <th className="px-4 py-3 font-bold">الربح</th>
                      <th className="px-4 py-3 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {inventoryProfit.reportRows.map((row, index) => {
                      const statusLabels = {
                        included: ['داخل الحساب', 'text-green-700 bg-green-50'],
                        'missing-cost': ['بدون سعر شراء', 'text-amber-800 bg-amber-50'],
                        'lookup-error': ['تعذر تحميل سعر الشراء', 'text-red-700 bg-red-50'],
                        'missing-selling-price': ['بعض الأصناف بدون سعر بيع', 'text-amber-800 bg-amber-50'],
                        'no-stock': ['بدون مخزون', 'text-gray-600 bg-gray-100']
                      };
                      const [statusLabel, statusClass] = statusLabels[row.status] || statusLabels.included;

                      return (
                        <tr key={`${row.id ?? 'product'}-${index}`} className="hover:bg-gray-50">
                          <td className="px-4 py-3">
                            <p className="font-bold text-gray-900">{row.name}</p>
                            {row.sku && <p className="text-xs text-gray-500 mt-0.5">SKU: {row.sku}</p>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {row.accountedQuantity === row.stockQuantity
                              ? `${row.stockQuantity} قطعة`
                              : `${row.accountedQuantity} من ${row.stockQuantity} قطعة`}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{formatInventoryCurrency(row.averageSellingPrice)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{formatInventoryCurrency(row.purchasePrice)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{formatInventoryCurrency(row.salesValue)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{formatInventoryCurrency(row.costValue)}</td>
                          <td className={`px-4 py-3 whitespace-nowrap font-bold ${row.profit === null ? 'text-gray-400' : row.profit >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                            {formatInventoryCurrency(row.profit)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusClass}`}>
                              {statusLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <footer className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 sm:px-6 border-t border-gray-200 bg-gray-50">
                <p className="text-xs text-gray-500">
                  الربح = (سعر البيع الحالي − سعر الشراء) × الكمية. اسحب الجدول أفقيًا لعرض كل التفاصيل.
                </p>
                <button
                  type="button"
                  onClick={() => setShowInventoryProfitReport(false)}
                  className="bg-gray-800 hover:bg-gray-900 text-white px-5 py-2 rounded-lg font-semibold"
                >
                  إغلاق التقرير
                </button>
              </footer>
            </section>
          </div>
        )}

        {showCompanyAuditReport && companyAuditReport && (
          <div
            id="company-audit-overlay"
            className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-5"
            onClick={() => setShowCompanyAuditReport(false)}
          >
            <section
              id="company-audit-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="company-audit-title"
              className="w-full max-w-[1500px] max-h-[95vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={event => event.stopPropagation()}
            >
              <header className="flex items-start justify-between gap-4 p-4 sm:p-6 border-b border-gray-200 bg-gradient-to-r from-slate-50 to-blue-50 no-print">
                <div>
                  <div className="flex items-center gap-3">
                    <span className="text-3xl" aria-hidden="true">🧾</span>
                    <div>
                      <h2 id="company-audit-title" className="text-xl sm:text-2xl font-black text-slate-900">
                        تقرير جرد الشركة
                      </h2>
                      <p className="text-sm text-slate-600 mt-1">
                        ملخص استثماري للمخزون — {companyAuditReport.productCount} منتج رئيسي، {companyAuditReport.rowCount} سطر مخزون
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      document.body.classList.add('company-audit-printing');
                      const removePrintClass = () => document.body.classList.remove('company-audit-printing');
                      window.addEventListener('afterprint', removePrintClass, { once: true });
                      window.print();
                    }}
                    className="bg-gradient-to-r from-slate-800 to-blue-800 hover:from-slate-900 hover:to-blue-900 text-white px-4 py-2.5 rounded-xl text-sm font-bold shadow-md"
                  >
                    طباعة / PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCompanyAuditReport(false)}
                    aria-label="إغلاق التقرير"
                    className="shrink-0 w-10 h-10 rounded-full bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 text-2xl leading-none"
                  >
                    ×
                  </button>
                </div>
              </header>

              <div className="hidden print:block p-6 pb-2">
                <div className="border-b-2 border-slate-900 pb-3">
                  <h1 className="text-3xl font-black text-center text-slate-900">تقرير جرد الشركة</h1>
                  <p className="text-center text-sm mt-2 text-slate-700">
                    تاريخ التقرير: {new Date(companyAuditReport.generatedAt).toLocaleString('ar-EG')}
                  </p>
                  <p className="text-center text-xs mt-1 text-slate-600">
                    {companyAuditReport.productCount} منتج رئيسي — {companyAuditReport.rowCount} سطر مخزون
                  </p>
                </div>
              </div>

              <div className="print-company-summary grid grid-cols-2 lg:grid-cols-6 gap-3 p-4 sm:px-6 border-b border-gray-100">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-700">المنتجات الرئيسية</p>
                  <p className="font-black text-lg">{companyAuditReport.productCount}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-700">أسطر التقرير</p>
                  <p className="font-black text-lg">{companyAuditReport.rowCount}</p>
                </div>
                <div className="rounded-xl bg-blue-50 p-3">
                  <p className="text-xs text-blue-700">إجمالي كمية المخزون</p>
                  <p className="font-black text-lg">
                    {companyAuditReport.rows.reduce((sum, row) => sum + row.stockQuantity, 0)} قطعة
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <p className="text-xs text-emerald-700">قيمة بيع المخزون المسعّر</p>
                  <p className="font-black text-lg">
                    {formatInventoryCurrency(companyAuditReport.rows.reduce((sum, row) => sum + row.salesValue, 0))}
                  </p>
                </div>
                <div className="rounded-xl bg-violet-50 p-3">
                  <p className="text-xs text-violet-700">إجمالي تكلفة المخزون المسعّر</p>
                  <p className="font-black text-lg">
                    {formatInventoryCurrency(companyAuditReport.rows.reduce((sum, row) =>
                      sum + (row.costValue === null ? 0 : row.costValue), 0
                    ))}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 p-3">
                  <p className="text-xs text-amber-700">أسطر سعر شراء غير مسجل</p>
                  <p className="font-black text-lg">
                    {companyAuditReport.rows.filter(row => row.purchasePrice <= 0).length}
                  </p>
                </div>
              </div>

              <div className="overflow-auto flex-1">
                <table className="company-audit-table min-w-[900px] w-full text-sm text-right border-collapse">
                  <thead className="sticky top-0 bg-slate-900 text-white z-10">
                    <tr>
                      <th className="px-2 py-3 font-bold w-12">م</th>
                      <th className="px-3 py-3 font-bold">الصورة</th>
                      <th className="px-3 py-3 font-bold">المنتج</th>
                      <th className="px-3 py-3 font-bold">الكمية</th>
                      <th className="px-3 py-3 font-bold">سعر البيع</th>
                      <th className="px-3 py-3 font-bold">سعر الشراء</th>
                      <th className="px-3 py-3 font-bold">قيمة البيع</th>
                      <th className="px-3 py-3 font-bold">التكلفة</th>
                      <th className="px-3 py-3 font-bold">الربح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {companyAuditReport.rows.map((row, index) => (
                      <tr key={`${row.id}-${index}`} className={index % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="px-2 py-2 text-center font-bold text-slate-700">{index + 1}</td>
                        <td className="px-3 py-2">
                          {row.image ? (
                            <img
                              src={row.image}
                              alt=""
                              className="w-14 h-14 object-contain rounded-lg border border-slate-200 bg-white mx-auto"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-lg border border-dashed border-slate-300 bg-slate-100 flex items-center justify-center text-slate-400 mx-auto">
                              —
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-900">{row.name}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{row.stockQuantity} قطعة</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.sellingPrice > 0 ? formatInventoryCurrency(row.sellingPrice) : 'لسا متكتبش'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.purchasePrice > 0 ? formatInventoryCurrency(row.purchasePrice) : 'لسا متكتبش'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{formatInventoryCurrency(row.salesValue)}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.costValue === null ? 'لسا متكتبش' : formatInventoryCurrency(row.costValue)}
                        </td>
                        <td className={`px-3 py-2.5 whitespace-nowrap font-bold ${row.profit === null ? 'text-gray-400' : row.profit >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                          {row.profit === null ? '—' : formatInventoryCurrency(row.profit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <footer className="flex items-center justify-between gap-3 p-4 sm:px-6 border-t border-gray-200 bg-gray-50 no-print">
                <p className="text-xs text-gray-500">
                  الربح = (سعر البيع − سعر الشراء) × الكمية المتاحة.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCompanyAuditReport(false)}
                  className="bg-gray-800 hover:bg-gray-900 text-white px-5 py-2 rounded-lg font-semibold"
                >
                  إغلاق
                </button>
              </footer>
            </section>
          </div>
        )}

        <style jsx global>{`
          @media print {
            @page {
              size: landscape;
              margin: 8mm;
            }
            html,
            body {
              height: auto !important;
              overflow: visible !important;
              background: white !important;
            }
            body.company-audit-printing * {
              visibility: hidden;
            }
            #company-audit-overlay,
            #company-audit-overlay * {
              visibility: visible;
            }
            #company-audit-overlay {
              position: static !important;
              display: block !important;
              width: 100% !important;
              height: auto !important;
              min-height: 0 !important;
              max-height: none !important;
              background: white !important;
              padding: 0 !important;
            }
            #company-audit-modal {
              max-height: none !important;
              max-width: none !important;
              width: 100% !important;
              height: auto !important;
              overflow: visible !important;
              box-shadow: none !important;
              border-radius: 0 !important;
              display: block !important;
            }
            #company-audit-modal .no-print {
              display: none !important;
            }
            #company-audit-modal .overflow-auto {
              overflow: visible !important;
              max-height: none !important;
              height: auto !important;
            }
            #company-audit-modal .print-company-summary,
            #company-audit-modal [class*="grid-cols-"] {
              break-inside: avoid;
            }
            #company-audit-modal .print-company-summary {
              display: grid !important;
              grid-template-columns: repeat(6, 1fr) !important;
              gap: 2mm !important;
              padding: 2mm 0 !important;
              font-size: 7px !important;
            }
            #company-audit-modal .print-company-summary p {
              margin: 0 !important;
            }
            #company-audit-modal .print-company-summary [class*="rounded"] {
              border: 1px solid #94a3b8;
              padding: 2mm !important;
            }
            #company-audit-modal table {
              min-width: 0 !important;
              width: 100% !important;
              font-size: 6.5px !important;
              table-layout: fixed !important;
              border: 1px solid #334155 !important;
              border-collapse: collapse !important;
            }
            #company-audit-modal th,
            #company-audit-modal td {
              padding: 2px 3px !important;
              border: 1px solid #94a3b8 !important;
              overflow-wrap: anywhere;
            }
            #company-audit-modal tr {
              break-inside: avoid;
              page-break-inside: avoid;
            }
            #company-audit-modal thead {
              display: table-header-group;
            }
            #company-audit-modal tbody tr:nth-child(even) {
              background: #f8fafc !important;
            }
            #company-audit-modal th {
              background: #0f172a !important;
              color: white !important;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            #company-audit-modal img {
              width: 24px !important;
              height: 24px !important;
              border: 0 !important;
            }
            #company-audit-modal .company-audit-table th:nth-child(1),
            #company-audit-modal .company-audit-table td:nth-child(1) {
              width: 4% !important;
            }
            #company-audit-modal .company-audit-table th:nth-child(2),
            #company-audit-modal .company-audit-table td:nth-child(2) {
              width: 8% !important;
            }
            #company-audit-modal .company-audit-table th:nth-child(3),
            #company-audit-modal .company-audit-table td:nth-child(3) {
              width: 22% !important;
            }
            #company-audit-modal .company-audit-table th:nth-child(n+4) {
              width: 11% !important;
            }
            #company-audit-modal .company-audit-table td:nth-child(n+4) {
              width: 11% !important;
              text-align: center;
            }
          }
        `}</style>

        {/* Search & Filter */}
        <div className="mb-6 bg-white rounded-xl shadow-sm p-4 border border-gray-100">
          <div className="flex flex-col gap-3">
            {/* Search - Full width on mobile */}
            <div className="w-full relative">
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                {searching ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-blue-500 border-t-transparent"></div>
                ) : (
                  '🔍'
                )}
              </span>
              <input
                type="text"
                placeholder="ابحث بالاسم أو SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="border border-gray-200 rounded-lg px-4 pr-10 py-2.5 w-full focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
              />
              {searching && (
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-blue-600 font-medium">
                  جاري البحث...
                </span>
              )}
            </div>
            
            {/* Filters Row - 3 selects + refresh button */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <select
                className="border border-gray-200 rounded-lg px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white font-medium text-sm"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
                disabled={loading}
              >
                <option value="all">{loading ? 'جاري التحميل...' : '🏷️ كل الفئات'}</option>
                {Array.isArray(categories) &&
                  categories
                    .filter(c => c.count > 0)
                    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
                    .map(c => (
                      <option key={c.id} value={c.id}>{c.name}{c.count ? ` (${c.count})` : ''}</option>
                    ))}
              </select>
              <select
                className="border border-gray-200 rounded-lg px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white font-medium text-sm"
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">📊 كل الحالات</option>
                <option value="publish">✓ منشور</option>
                <option value="draft">✎ مسودة</option>
                <option value="pending">⏳ قيد المراجعة</option>
                <option value="private">🔒 خاص</option>
                <option value="future">📅 مجدول</option>
              </select>
              <select
                className="border border-gray-200 rounded-lg px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent bg-white font-medium text-sm"
                value={filterImages}
                onChange={(e) => {
                  setFilterImages(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">🖼️ كل المنتجات</option>
                <option value="no-images">🚫 بدون صور (الكل)</option>
                <option value="no-images-with-stock">🚫📦 بدون صور وفيه كمية</option>
                <option value="no-images-out-of-stock">🚫❌ بدون صور ونفذت الكمية</option>
                <option value="no-purchase-price">💲 بدون سعر شراء</option>
                <option value="no-purchase-price-with-stock">💲📦 بدون سعر شراء وفيه مخزون</option>
              </select>
              {/* Admin: Vendor Selector */}
              {isAdminUser && (
                <select
                  className="border border-red-300 rounded-lg px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent bg-red-50 font-medium text-sm text-red-800"
                  value={selectedVendorId}
                  onChange={(e) => setSelectedVendorId(e.target.value)}
                >
                  <option value="">👑 كل التجار (أدمن)</option>
                  {vendorsList.map((vendor) => (
                    <option key={vendor.id} value={vendor.id}>{vendor.name}</option>
                  ))}
                </select>
              )}
              <button
                onClick={() => {
                  setSearch('');
                  setCategory('all');
                  setFilterStatus('all');
                  setFilterImages('all');
                  setPage(1); // 🆕 إعادة تعيين الـ page للـ 1
                  fetchProducts(true, selectedVendorId, 1); // 🔥 Force refresh
                }}
                disabled={loading}
                className="px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-all font-medium text-sm"
                title="تحديث المنتجات من السيرفر"
              >
                <span className={loading ? 'animate-spin' : ''}>🔄</span>
                <span>تحديث</span>
              </button>
            </div>
          </div>
        </div>

      {/* Products Grid */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {Array.from({ length: 20 }).map((_, idx) => (
            <SkeletonCard key={idx} />
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="text-center py-16">
          {search || category !== 'all' || filterStatus !== 'all' || filterImages !== 'all' ? (
            // رسالة عدم وجود نتائج بحث
            <>
              <div className="text-6xl mb-4">🔍</div>
              <p className="text-gray-700 text-xl font-semibold mb-2">لا توجد نتائج</p>
              <p className="text-gray-500 text-sm mb-4">
                {search && `لم نجد أي منتجات تطابق "${search}"`}
                {!search && 'لا توجد منتجات تطابق الفلاتر المحددة'}
              </p>
              <button
                onClick={() => {
                  setSearch('');
                  setCategory('all');
                  setFilterStatus('all');
                  setFilterImages('all');
                }}
                className="mt-4 bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition-all shadow-sm"
              >
                🔄 إعادة تعيين البحث
              </button>
            </>
          ) : (
            // رسالة عدم وجود منتجات أصلاً
            <>
              <div className="text-6xl mb-4">📦</div>
              <p className="text-gray-500 text-lg">لا توجد منتجات حتى الآن</p>
              <Link
                href="/warehouse/add"
                className="inline-block mt-4 bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition"
              >
                أضف منتج جديد
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {productsWithUniqueKeys.map((product) => {
            // 🎨 حساب المخزون للمنتجات المتعددة (Variable Products)
            let stockQty = product.stock_quantity ?? 0;
            let manageStock = product.manage_stock;
            
            // إذا كان المنتج متعدد (variable) وعنده variations، نجمع المخزون من كل الـ variations
            if (product.type === 'variable' && product.variations && Array.isArray(product.variations)) {
              const totalVariationsStock = product.variations.reduce((total, variation) => {
                // نجمع فقط الـ variations اللي بتدير المخزون
                if (variation.manage_stock && variation.stock_quantity) {
                  return total + (Number(variation.stock_quantity) || 0);
                }
                return total;
              }, 0);
              
              // لو في variations بتدير المخزون، نستخدم المجموع
              const hasStockManagement = product.variations.some(v => v.manage_stock);
              if (hasStockManagement) {
                stockQty = totalVariationsStock;
                manageStock = true;
              }
            }
            
            const isLowStock = manageStock && stockQty > 0 && stockQty <= 5;
            const isOutOfStock = manageStock && stockQty === 0;
            
            return (
              <div
                key={product.uniqueKey}
                className="bg-white rounded-xl shadow-sm hover:shadow-xl transition-all duration-300 hover:-translate-y-1 flex flex-col border border-gray-100 overflow-hidden group"
              >
                {/* Image Container */}
                <div className="relative w-full h-44 overflow-hidden bg-gradient-to-br from-gray-50 to-gray-100 cursor-pointer">
                  <img
                    src={product.images?.[0]?.src || vendorLogo || "/placeholder.webp"}
                    alt={product.name}
                    className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-110"
                    loading="lazy"
                    onClick={() => setImageModal(product.images?.[0]?.src || vendorLogo)}
                  />
                  
                  {/* Status Badge - Top Left */}
                  <span
                    className={`absolute top-2 left-2 px-2.5 py-1 rounded-full text-white text-[10px] font-bold shadow-lg backdrop-blur-sm ${
                      product.status === "publish"
                        ? "bg-gradient-to-r from-green-500 to-green-600"
                        : product.status === "draft"
                        ? "bg-gradient-to-r from-yellow-500 to-yellow-600"
                        : product.status === "pending"
                        ? "bg-gradient-to-r from-orange-500 to-orange-600"
                        : product.status === "private"
                        ? "bg-gradient-to-r from-purple-500 to-purple-600"
                        : product.status === "future"
                        ? "bg-gradient-to-r from-blue-500 to-blue-600"
                        : "bg-gradient-to-r from-gray-500 to-gray-600"
                    }`}
                  >
                    {product.status === "publish"
                      ? "✓ منشور"
                      : product.status === "draft"
                      ? "✎ مسودة"
                      : product.status === "pending"
                      ? "⏳ مراجعة"
                      : product.status === "private"
                      ? "🔒 خاص"
                      : product.status === "future"
                      ? "📅 مجدول"
                      : product.status}
                  </span>

                  {/* Stock Badge - Top Right */}
                  {manageStock && (
                    <div className="absolute top-2 right-2">
                      {isOutOfStock ? (
                        <span className="px-2.5 py-1 bg-red-500 text-white text-[10px] font-bold rounded-full shadow-lg backdrop-blur-sm">
                          نفذ المخزون
                        </span>
                      ) : isLowStock ? (
                        <span className="px-2.5 py-1 bg-orange-500 text-white text-[10px] font-bold rounded-full shadow-lg backdrop-blur-sm">
                          ⚠️ {stockQty} متبقي
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 bg-green-600/90 text-white text-[10px] font-semibold rounded-full shadow-lg backdrop-blur-sm">
                          📦 {stockQty}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Sale Badge - Bottom Right */}
                  {product.sale_price && (
                    <div className="absolute bottom-2 right-2 bg-red-500 text-white px-2.5 py-1 rounded-full text-[10px] font-bold shadow-lg">
                      🔥 تخفيض
                    </div>
                  )}

                  {/* Variable Product Badge - Bottom Left */}
                  {product.type === 'variable' && (
                    <div className="absolute bottom-2 left-2 bg-purple-600 text-white px-2 py-1 rounded-full text-[9px] sm:text-[10px] font-bold shadow-lg flex items-center gap-1">
                      <span>🎨</span>
                      <span className="hidden sm:inline">متعدد</span>
                      {product.variations_count && (
                        <span className="bg-white/20 px-1.5 py-0.5 rounded-full">
                          {product.variations_count}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Content */}
                <div className="p-3 flex flex-col flex-grow">
                  {/* Product Name */}
                  <h2 
                    className="font-bold text-sm mb-2 line-clamp-2 min-h-[2.5rem] text-gray-800 group-hover:text-blue-600 transition-colors cursor-pointer"
                    onClick={() => setEditingProduct(product.id)}
                    title={product.name}
                  >
                    {product.name}
                  </h2>

                  {/* Categories */}
                  {product.categories && product.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-2">
                      {product.categories.slice(0, 2).map(cat => (
                        <span 
                          key={cat.id} 
                          className="text-[9px] bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full font-medium"
                        >
                          {cat.name}
                        </span>
                      ))}
                      {product.categories.length > 2 && (
                        <span className="text-[9px] text-gray-400 px-1">
                          +{product.categories.length - 2}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Price */}
                  <div className="mb-3 flex-grow">
                    {product.sale_price ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-red-600 font-bold text-lg">
                            {product.sale_price} 
                            <span className="text-xs mr-0.5">{product.currency || 'ج.م'}</span>
                          </span>
                          <span className="text-gray-400 line-through text-xs">
                            {product.regular_price}
                          </span>
                        </div>
                        <span className="text-[10px] text-green-600 font-semibold">
                          وفّر {(parseFloat(product.regular_price) - parseFloat(product.sale_price)).toFixed(0)} ج.م
                        </span>
                      </div>
                    ) : (
                      <div className="text-gray-900 font-bold text-lg">
                        {product.regular_price || product.price} 
                        <span className="text-xs font-normal text-gray-500 mr-1">
                          {product.currency || 'ج.م'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-col gap-2 mt-auto pt-2 border-t border-gray-100">
                    <div className="flex gap-2">
                      <button
                        className="flex-1 bg-gradient-to-r from-purple-500 to-purple-600 text-white px-3 py-2 rounded-lg hover:from-purple-600 hover:to-purple-700 transition-all text-xs sm:text-sm font-semibold shadow-sm hover:shadow-md"
                        onClick={() => setEditingProduct(product.id)}
                        title="تعديل المنتج"
                      >
                        ✏️ <span>تعديل</span>
                      </button>
                      <button
                        className="bg-gradient-to-r from-red-500 to-red-600 text-white px-3 py-2 rounded-lg hover:from-red-600 hover:to-red-700 transition-all text-xs sm:text-sm font-semibold shadow-sm hover:shadow-md"
                        onClick={() => setDeletingProduct(product)}
                        title="حذف المنتج"
                      >
                        🗑️
                      </button>
                    </div>
                    <select
                      disabled={updating}
                      className="w-full border border-gray-200 rounded-lg px-2 py-2 text-[10px] sm:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 bg-white cursor-pointer"
                      value={product.status}
                      onChange={(e) =>
                        handleUpdateProduct({
                          id: product.id,
                          status: e.target.value,
                        })
                      }
                    >
                      <option value="publish">✓ منشور</option>
                      <option value="draft">✎ مسودة</option>
                      <option value="pending">⏳ مراجعة</option>
                    </select>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {/* عدد المنتجات المعروضة + Pagination Controls */}
      <div className="flex flex-col gap-4 mt-8 mb-4">
        <div className="flex justify-center items-center flex-wrap gap-4">
          <div className="px-6 py-3 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-xl font-bold shadow-md">
            📦 عدد المنتجات: {filteredProducts.length} من {products.length}
          </div>
          
          {/* 🆕 Pagination Controls - فقط لما تكون بدون vendor_id */}
          {!selectedVendorId && totalPages > 1 && (
            <div className="flex items-center gap-2 bg-white rounded-xl shadow-md px-4 py-3 border border-gray-200">
              <button
                onClick={() => {
                  if (page > 1) {
                    setPage(page - 1);
                    fetchProducts(false, selectedVendorId, page - 1);
                  }
                }}
                disabled={page === 1 || loading}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-all font-medium text-sm"
              >
                ← السابق
              </button>
              
              <div className="px-4 py-2 text-center min-w-[120px] font-semibold text-gray-700">
                صفحة <span className="text-blue-600">{page}</span> من <span className="text-blue-600">{totalPages}</span>
              </div>
              
              <button
                onClick={() => {
                  if (page < totalPages) {
                    setPage(page + 1);
                    fetchProducts(false, selectedVendorId, page + 1);
                  }
                }}
                disabled={page === totalPages || loading}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-all font-medium text-sm"
              >
                التالي →
              </button>
            </div>
          )}
          
          {/* لما تكون vendor محدد - لا pagination */}
          {selectedVendorId && (
            <div className="px-6 py-3 bg-gradient-to-r from-orange-600 to-red-700 text-white rounded-xl font-semibold shadow-md text-sm">
              ✓ تم تحميل كل منتجات هذا التاجر ({products.length} منتج)
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {imageModal && (
        <ImageModal src={imageModal} onClose={() => setImageModal(null)} />
      )}

      {/* Invoice Upload Modal */}
      <InvoiceUploadModal
        isOpen={showInvoiceUpload}
        onClose={() => setShowInvoiceUpload(false)}
        onSuccess={(product) => {
          // handleQuickAddSuccess is called for each product
          handleQuickAddSuccess(product);
        }}
        setToast={setToast}
      />

      {/* Edit Product Modal */}
      <ProductFormModal
        isOpen={!!editingProduct}
        onClose={() => setEditingProduct(null)}
        mode="edit"
        productId={editingProduct}
        onSuccess={(data) => {
          setToast({ message: '✅ تم تعديل المنتج بنجاح', type: 'success' });
          setTimeout(() => setToast(null), 3000);
          fetchProducts(true, selectedVendorId, page);
        }}
      />

      {/* Add Product Modal */}
      <ProductFormModal
        isOpen={showQuickAdd}
        onClose={() => setShowQuickAdd(false)}
        mode="create"
        onSuccess={(data) => {
          setToast({ message: '✅ تم إضافة المنتج بنجاح', type: 'success' });
          setTimeout(() => setToast(null), 3000);
          // 🔥 Force refresh - لو تاجر محدد نرجع صفحة 1، وإلا نفس الصفحة الحالية
          fetchProducts(true, selectedVendorId, selectedVendorId ? 1 : page);
        }}
      />

      {/* Bulk Upload Modal */}
      <BulkUploadModal
        isOpen={showBulkUpload}
        onClose={() => setShowBulkUpload(false)}
        onSuccess={handleQuickAddSuccess}
        setToast={setToast}
      />

      {/* Bundle Link Modal - Original from POS */}
      <BundleLinkModal
        isOpen={showBundleModal}
        onClose={() => setShowBundleModal(false)}
        allProducts={products}
        vendorId={vendorInfo?.id}
      />

      {/* Product Links Modal */}
      {showProductLinks && (
        <div 
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setShowProductLinks(false)}
        >
          <div 
            className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-cyan-700 text-white p-6 flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold mb-1">🔗 روابط المنتجات</h2>
                <p className="text-blue-100 text-sm">شارك روابط منتجاتك مع العملاء</p>
              </div>
              <button
                onClick={() => setShowProductLinks(false)}
                className="text-white hover:bg-white/20 rounded-full w-10 h-10 flex items-center justify-center text-2xl transition-all"
              >
                ×
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4 overflow-y-auto max-h-[calc(80vh-120px)]">
              {/* Website Link */}
              <div className="bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-xl p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="bg-green-600 text-white rounded-full w-10 h-10 flex items-center justify-center text-xl">
                    🌐
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-800">رابط متجرك الإلكتروني</h3>
                    <p className="text-sm text-gray-600">شارك هذا الرابط لعرض جميع منتجاتك</p>
                  </div>
                </div>
                <div className="bg-white border border-green-200 rounded-lg p-3 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={`https://spare2app.com/stores/${vendorInfo?.id || 'your-store'}`}
                    className="flex-1 bg-transparent text-sm font-mono text-gray-700 outline-none"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(`https://spare2app.com/stores/${vendorInfo?.id || 'your-store'}`);
                      setToast({ message: '✅ تم نسخ رابط المتجر', type: 'success' });
                      setTimeout(() => setToast(null), 2000);
                    }}
                    className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition-all font-semibold text-sm"
                  >
                    📋 نسخ
                  </button>
                </div>
              </div>

              {/* Products API Link */}
              <div className="bg-gradient-to-r from-blue-50 to-cyan-50 border border-blue-200 rounded-xl p-4">
                <div className="flex items-center gap-3 mb-3">
                  <div className="bg-blue-600 text-white rounded-full w-10 h-10 flex items-center justify-center text-xl">
                    📦
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-800">API المنتجات (JSON)</h3>
                    <p className="text-sm text-gray-600">للمطورين: استعلام جميع منتجاتك بصيغة JSON</p>
                  </div>
                </div>
                <div className="bg-white border border-blue-200 rounded-lg p-3 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={`https://api.spare2app.com/wp-json/wc/v3/products?vendor=${vendorInfo?.id || 'your-id'}`}
                    className="flex-1 bg-transparent text-sm font-mono text-gray-700 outline-none"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(`https://api.spare2app.com/wp-json/wc/v3/products?vendor=${vendorInfo?.id || 'your-id'}`);
                      setToast({ message: '✅ تم نسخ رابط API', type: 'success' });
                      setTimeout(() => setToast(null), 2000);
                    }}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-all font-semibold text-sm"
                  >
                    📋 نسخ
                  </button>
                </div>
              </div>

              {/* Info Note */}
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-sm">
                <div className="flex items-start gap-2">
                  <span className="text-xl">💡</span>
                  <div>
                    <p className="font-semibold text-gray-800 mb-1">كيفية الاستخدام:</p>
                    <ul className="text-gray-600 space-y-1 mr-4">
                      <li>• شارك رابط المتجر مع عملائك لتصفح المنتجات</li>
                      <li>• استخدم رابط API لربط منتجاتك مع تطبيقات أخرى</li>
                      <li>• يمكنك فتح الروابط في متصفح للتجربة</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="bg-gray-50 border-t border-gray-200 p-4 flex justify-end">
              <button
                onClick={() => setShowProductLinks(false)}
                className="bg-gray-600 text-white px-6 py-2.5 rounded-lg hover:bg-gray-700 transition-all font-semibold"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingProduct && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100000] p-4 animate-fadeIn"
          onClick={() => !deleting && setDeletingProduct(null)}
        >
          <div 
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-scaleIn"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-red-600 to-red-700 text-white p-6 flex items-center gap-4">
              <div className="bg-white/20 rounded-full w-14 h-14 flex items-center justify-center text-3xl">
                ⚠️
              </div>
              <div>
                <h2 className="text-xl font-bold">تأكيد حذف المنتج</h2>
                <p className="text-red-100 text-sm mt-1">هذا الإجراء لا يمكن التراجع عنه</p>
              </div>
            </div>

            {/* Content */}
            <div className="p-6">
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-4">
                <p className="font-bold text-gray-800 mb-2">المنتج المراد حذفه:</p>
                <p className="text-gray-700 text-lg font-semibold">{deletingProduct.name}</p>
                {deletingProduct.sku && (
                  <p className="text-sm text-gray-500 mt-1">SKU: {deletingProduct.sku}</p>
                )}
              </div>
              
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
                <div className="flex items-start gap-2 text-sm text-red-800">
                  <span className="text-xl">🚨</span>
                  <div>
                    <p className="font-semibold mb-1">تحذير:</p>
                    <ul className="space-y-1 mr-4 text-xs">
                      <li>• سيتم حذف المنتج نهائياً من النظام</li>
                      <li>• لن تتمكن من استعادته بعد الحذف</li>
                      <li>• سيتم حذف جميع البيانات المرتبطة به</li>
                    </ul>
                  </div>
                </div>
              </div>

              <p className="text-gray-600 text-sm mb-6">
                هل أنت متأكد من رغبتك في حذف هذا المنتج؟
              </p>

              {/* Actions */}
              <div className="flex gap-3">
                <button
                  onClick={() => !deleting && setDeletingProduct(null)}
                  disabled={deleting}
                  className="flex-1 bg-gray-100 text-gray-700 px-6 py-3 rounded-xl hover:bg-gray-200 transition-all font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  إلغاء
                </button>
                <button
                  onClick={() => handleDeleteProduct(deletingProduct.id)}
                  disabled={deleting}
                  className="flex-1 bg-gradient-to-r from-red-600 to-red-700 text-white px-6 py-3 rounded-xl hover:from-red-700 hover:to-red-800 transition-all font-semibold shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {deleting ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent"></div>
                      <span>جاري الحذف...</span>
                    </>
                  ) : (
                    <>
                      <span>🗑️</span>
                      <span>حذف نهائياً</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && <Toast {...toast} onClose={() => setToast(null)} />}
      </div>
    </div>
  );
}
