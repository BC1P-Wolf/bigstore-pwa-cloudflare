import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  calculateItemTotal,
  calculateMontanteApValidaItem,
  calculateMontanteItem,
  getAccountSubcategory,
  getCanonicalCartCategory,
  isComboProduct,
  isMontanteApValidaProduct,
  isMontanteProduct,
  resolveApValidaBounds,
} from '../services/orderService';
import { capitalizeProductName } from '../utils/textUtils';
import { normalizeHouseName } from '../utils/housesCatalog';

const CartContext = createContext();

// Máximo de itens por carrinho (mesmo limite validado no servidor)
const MAX_CART_ITEMS = 10;

function resolveProductMaxWalletPercent(product) {
  if (typeof product?.maxWalletPercent === 'number' && !isNaN(product.maxWalletPercent)) {
    return Math.max(0, Math.min(100, Number(product.maxWalletPercent)));
  }
  const cat = String(product?.category || '').trim().toLowerCase();
  if (cat === 'raspadinha') return 100;
  if (cat === 'recargas') return 0;
  return 5;
}

export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState(() => {
    try {
      const saved = localStorage.getItem('vendario_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('vendario_cart', JSON.stringify(cartItems));
    } catch (e) {
      console.warn('Erro ao salvar carrinho no cache local:', e);
    }
  }, [cartItems]);

  /**
   * Adiciona um item ao carrinho.
   * Impede mistura de categorias diferentes (Contas vs Montante) no mesmo carrinho.
   */
  const addToCart = (product, quantity = 1, customLink = '', options = {}) => {
    const {
      montanteAmount: rawMontanteAmount,
      apValidaAmount: rawApValidaAmount,
      replaceCart = false,
    } = options || {};
    const trimmedLink = (customLink || '').trim();

    const normCategory = (product.category || '').toLowerCase();
    const isMontante = isMontanteProduct(product);
    const isMontanteApValida = isMontanteApValidaProduct(product);
    const isAnyMontante = isMontante || isMontanteApValida;
    const isCombo = isComboProduct(product);
    const isRaspadinha = normCategory === 'raspadinha';
    const isService =
      !isCombo &&
      !isAnyMontante &&
      (normCategory === 'service' ||
        normCategory === 'serviço' ||
        normCategory === 'servico' ||
        normCategory === 'contas' ||
        normCategory === 'conta');
    const requiresHouse = !isRaspadinha && (isService || isAnyMontante || isCombo);
    const selectedHouse = requiresHouse ? normalizeHouseName(options?.house || options?.casa || '') : '';

    if (requiresHouse && !selectedHouse) {
      throw new Error('Selecione a casa de destino.');
    }

    if ((isService || isAnyMontante || isCombo || product.requiresLink) && !trimmedLink) {
      throw new Error('Informe o link de destino.');
    }

    const incomingCat = getCanonicalCartCategory(product);
    if (incomingCat === 'recargas') {
      throw new Error('Pacotes de recarga e proxy são pagos diretamente no produto ou em Meu Proxy.');
    }
    if (!replaceCart && cartItems.length > 0) {
      const currentCartCat = getCanonicalCartCategory(cartItems[0]);
      if (currentCartCat !== incomingCat) {
        const CATEGORY_LABELS = {
          montante: 'Montante',
          montante_ap_valida: 'Montante AP Válida',
          raspadinha: 'Raspadinha',
          contas: 'Contas',
        };
        const currentLabel = CATEGORY_LABELS[currentCartCat] || 'Contas';
        const incomingLabel = CATEGORY_LABELS[incomingCat] || 'Contas';
        const conflictErr = new Error(
          `Seu carrinho já possui itens de ${currentLabel}. Finalize este pedido antes de adicionar ${incomingLabel}.`
        );
        conflictErr.code = 'MIXED_CART_CATEGORY';
        throw conflictErr;
      }
    }

    const willAddNewLine = isAnyMontante
      ? true
      : !cartItems.some(
          (item) =>
            item.id === product.id &&
            (item.customLink || '') === trimmedLink &&
            (item.house || '') === selectedHouse
        );
    if (!replaceCart && willAddNewLine && cartItems.length >= MAX_CART_ITEMS) {
      const limitErr = new Error(
        `O carrinho pode ter no máximo ${MAX_CART_ITEMS} itens. Finalize este pedido para adicionar outros.`
      );
      limitErr.code = 'CART_ITEM_LIMIT';
      throw limitErr;
    }

    if (isMontanteApValida) {
      const { min: apMin, max: apMax } = resolveApValidaBounds(product);
      const calc = calculateMontanteApValidaItem(product, rawMontanteAmount, rawApValidaAmount);
      const accountsCount = Math.min(calc.maxContas, Math.max(1, Number(options.contas || options.accountsCount) || 1));
      const newApValidaItem = {
        cartItemId: `${product.id}-${calc.montanteAmount}-${calc.apValidaAmount}-${Date.now()}-${Math.random().toString(36).substring(7)}`,
        id: product.id,
        name: calc.displayName,
        price: calc.total,
        imageUrl: product.imageUrl || null,
        category: 'Montante AP Válida',
        description: product.description || '',
        montanteMin: Number(product.montanteMin) || 200,
        montanteMax: Number(product.montanteMax) || 1000,
        apValidaMin: apMin,
        apValidaMax: apMax,
        montanteTiers: product.montanteTiers || [],
        apValidaTiers: product.apValidaTiers || [],
        baseRatePercent: product.baseRatePercent || calc.montanteRatePercent,
        apValidaBaseRatePercent: product.apValidaBaseRatePercent || calc.apValidaRatePercent,
        montanteAmount: calc.montanteAmount,
        montanteRatePercent: calc.montanteRatePercent,
        montantePrice: calc.montantePrice,
        apValidaAmount: calc.apValidaAmount,
        apValidaRatePercent: calc.apValidaRatePercent,
        apValidaPrice: calc.apValidaPrice,
        contas: accountsCount,
        minOrderQuantity: 1,
        quantityPromotions: [],
        maxWalletPercent: resolveProductMaxWalletPercent(product),
        house: selectedHouse,
        customLink: trimmedLink || null,
        quantity: 1,
        discountPercent: 0,
        totalPrice: calc.total,
      };

      setCartItems((prevItems) => {
        const baseList = replaceCart ? [] : prevItems;
        return [...baseList, newApValidaItem];
      });
      return;
    }

    if (isMontante) {
      const calc = calculateMontanteItem(product, rawMontanteAmount);
      const accountsCount = Math.max(1, Number(options.contas || options.accountsCount) || 1);
      const newMontanteItem = {
        cartItemId: `${product.id}-${calc.montanteAmount}-${Date.now()}-${Math.random().toString(36).substring(7)}`,
        id: product.id,
        name: calc.displayName,
        price: calc.total,
        imageUrl: product.imageUrl || null,
        category: 'Montante',
        description: product.description || '',
        montanteMin: Number(product.montanteMin) || 10,
        montanteMax: Number(product.montanteMax) || 1000,
        montanteAp: product.montanteAp,
        montanteTiers: product.montanteTiers || [],
        baseRatePercent: product.baseRatePercent || calc.ratePercent,
        montanteAmount: calc.montanteAmount,
        montanteRatePercent: calc.ratePercent,
        contas: accountsCount,
        minOrderQuantity: 1,
        quantityPromotions: [],
        maxWalletPercent: resolveProductMaxWalletPercent(product),
        house: selectedHouse,
        customLink: trimmedLink || null,
        quantity: 1,
        discountPercent: 0,
        totalPrice: calc.total,
      };

      setCartItems((prevItems) => {
        const baseList = replaceCart ? [] : prevItems;
        return [...baseList, newMontanteItem];
      });
      return;
    }

    const minQty = product.minOrderQuantity || 1;
    const initialQty = Math.max(quantity, minQty);

    setCartItems((prevItems) => {
      const baseList = replaceCart ? [] : prevItems;
      // Procura se já existe exatamente o mesmo produto com a MESMA casa e o MESMO link personalizado
      const existingIndex = baseList.findIndex(
        (item) =>
          item.id === product.id &&
          (item.customLink || '') === trimmedLink &&
          (item.house || '') === selectedHouse
      );

      if (existingIndex > -1) {
        const updated = [...baseList];
        const newQuantity = updated[existingIndex].quantity + initialQty;
        const promotions = isCombo ? [] : product.quantityPromotions;
        const calc = calculateItemTotal(product.price, newQuantity, promotions);

        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: newQuantity,
          discountPercent: calc.discountPercent,
          totalPrice: calc.total,
          maxWalletPercent: resolveProductMaxWalletPercent(product),
        };
        return updated;
      }

      // Novo item no carrinho
      const promotions = isCombo ? [] : product.quantityPromotions;
      const calc = calculateItemTotal(product.price, initialQty, promotions);
      const comboItems = isCombo && Array.isArray(product.comboItems) ? product.comboItems : undefined;
      const comboContas = isCombo && comboItems
        ? comboItems.reduce((acc, ci) => acc + Math.max(1, Number(ci?.quantity) || 1), 0)
        : undefined;
      const newItem = {
        cartItemId: `${product.id}-${Date.now()}-${Math.random().toString(36).substring(7)}`,
        id: product.id,
        name: capitalizeProductName(product.name),
        price: Number(product.price),
        imageUrl: product.imageUrl || null,
        category: product.category || 'Serviço',
        ...((isService || isCombo) ? { accountSubcategory: getAccountSubcategory(product) } : {}),
        description: product.description || '',
        minOrderQuantity: minQty,
        quantityPromotions: promotions || [],
        ...(comboItems ? { comboItems, contas: comboContas } : {}),
        ...(requiresHouse ? { house: selectedHouse } : {}),
        customLink: trimmedLink || null,
        quantity: initialQty,
        discountPercent: calc.discountPercent,
        totalPrice: calc.total,
        maxWalletPercent: resolveProductMaxWalletPercent(product),
      };

      return [...baseList, newItem];
    });
  };

  /**
   * Atualiza a quantidade de um item específico do carrinho (Serviço / Contas)
   */
  const updateQuantity = (cartItemId, newQty) => {
    setCartItems((prevItems) => {
      return prevItems.map((item) => {
        if (item.cartItemId === cartItemId && !isMontanteProduct(item) && !isMontanteApValidaProduct(item)) {
          const qty = Math.max(item.minOrderQuantity || 1, newQty);
          const promotions = isComboProduct(item) ? [] : item.quantityPromotions;
          const calc = calculateItemTotal(item.price, qty, promotions);
          return {
            ...item,
            quantity: qty,
            discountPercent: calc.discountPercent,
            totalPrice: calc.total,
          };
        }
        return item;
      });
    });
  };

  /**
   * Atualiza o valor do montante (de 10 em 10) de um item Montante ou Montante AP Válida no carrinho
   */
  const updateMontanteAmount = (cartItemId, nextAmount) => {
    setCartItems((prevItems) => {
      return prevItems.map((item) => {
        if (item.cartItemId === cartItemId && isMontanteApValidaProduct(item)) {
          const calc = calculateMontanteApValidaItem(item, nextAmount, item.apValidaAmount);
          return {
            ...item,
            name: calc.displayName,
            montanteAmount: calc.montanteAmount,
            montanteRatePercent: calc.montanteRatePercent,
            montantePrice: calc.montantePrice,
            apValidaAmount: calc.apValidaAmount,
            apValidaRatePercent: calc.apValidaRatePercent,
            apValidaPrice: calc.apValidaPrice,
            contas: Math.min(calc.maxContas, Math.max(1, Number(item.contas) || 1)),
            price: calc.total,
            totalPrice: calc.total,
          };
        }
        if (item.cartItemId === cartItemId && isMontanteProduct(item)) {
          const calc = calculateMontanteItem(item, nextAmount);
          return {
            ...item,
            name: calc.displayName,
            montanteAmount: calc.montanteAmount,
            montanteRatePercent: calc.ratePercent,
            contas: Math.min(calc.maxContas, Math.max(1, Number(item.contas) || 1)),
            price: calc.total,
            totalPrice: calc.total,
          };
        }
        return item;
      });
    });
  };

  /**
   * Atualiza o valor da AP Válida (de 10 em 10) de um item Montante AP Válida no carrinho
   */
  const updateApValidaAmount = (cartItemId, nextApValidaAmount) => {
    setCartItems((prevItems) => {
      return prevItems.map((item) => {
        if (item.cartItemId === cartItemId && isMontanteApValidaProduct(item)) {
          const calc = calculateMontanteApValidaItem(item, item.montanteAmount, nextApValidaAmount);
          return {
            ...item,
            name: calc.displayName,
            montanteAmount: calc.montanteAmount,
            montanteRatePercent: calc.montanteRatePercent,
            montantePrice: calc.montantePrice,
            apValidaAmount: calc.apValidaAmount,
            apValidaRatePercent: calc.apValidaRatePercent,
            apValidaPrice: calc.apValidaPrice,
            price: calc.total,
            totalPrice: calc.total,
          };
        }
        return item;
      });
    });
  };

  /**
   * Remove um item do carrinho
   */
  const removeFromCart = (cartItemId) => {
    setCartItems((prev) => prev.filter((item) => item.cartItemId !== cartItemId));
  };

  /**
   * Limpa o carrinho
   */
  const clearCart = () => {
    setCartItems([]);
  };

  /**
   * Calcula totais do carrinho
   */
  const subtotal = cartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const total = cartItems.reduce((acc, item) => acc + (typeof item.totalPrice === 'number' ? item.totalPrice : item.price * item.quantity), 0);
  const totalDiscount = Math.max(0, subtotal - total);
  const totalItemsCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const cartCategory = cartItems.length > 0 ? getCanonicalCartCategory(cartItems[0]) : null;

  const value = {
    cartItems,
    cartCategory,
    addToCart,
    updateQuantity,
    updateMontanteAmount,
    updateApValidaAmount,
    removeFromCart,
    clearCart,
    subtotal: Number(subtotal.toFixed(2)),
    total: Number(total.toFixed(2)),
    totalDiscount: Number(totalDiscount.toFixed(2)),
    totalItemsCount,
  };

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart deve ser usado dentro de CartProvider');
  }
  return context;
}
