import { useState } from 'react';
import type { Product } from '../types/pos';
import { CategoryIcon } from './icons';

interface ProductCardProps {
  product: Product;
  onSelect: (product: Product) => void;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function ProductCard({ product, onSelect }: ProductCardProps) {
  const [failedImage, setFailedImage] = useState<string>();
  const activeVariants = product.variants.filter((variant) => variant.isActive);
  const isAvailable = product.isActive && (product.variants.length === 0 || activeVariants.length > 0);
  const startingPrice = activeVariants.length
    ? Math.min(...activeVariants.map((variant) => variant.price))
    : product.basePrice;

  return (
    <button type="button" className="product-card" disabled={!isAvailable} onClick={() => onSelect(product)} aria-label={`Select ${product.name}`}>
      <span className="product-image-container">
        {product.imageUrl && product.imageUrl !== failedImage ? (
          <img src={product.imageUrl} alt="" className="product-img" loading="lazy" onError={() => setFailedImage(product.imageUrl)} />
        ) : (
          <span className="product-img-fallback" aria-hidden="true">
            <CategoryIcon name={product.category?.name || product.name} size={30} />
          </span>
        )}
      </span>
      <span className="product-card-body">
        <strong className="product-name">{product.name}</strong>
        {product.sku && <span className="register-product-sku">{product.sku}</span>}
      </span>
      <span className="product-card-footer">
        <span className="product-price">{isAvailable ? currency.format(startingPrice) : 'Unavailable'}{isAvailable && activeVariants.length > 1 ? '+' : ''}</span>
        {isAvailable && <span aria-hidden="true">+</span>}
      </span>
    </button>
  );
}
