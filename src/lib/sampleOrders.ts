export interface SampleOrderSeed {
  orderId: string;
  orderNumber: string;
  qrToken: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNeighborhood: string;
  customerCity: string;
  customerLat: number;
  customerLng: number;
  productName: string;
  productCategory: string;
  quantity: number;
  totalPriceFcfa: number;
  merchantName: string;
  merchantPhone: string;
  paymentStatus: 'paye' | 'a_la_livraison';
  deliveryFeeFcfa: number;
  notes: string;
}

/**
 * Realistic SHOP CONNECT orders across Dakar, Senegal for immediate testing.
 * Ordered deliberately out of distance order so GPS sorting visibly rearranges them!
 */
export const SHOP_CONNECT_SAMPLE_ORDERS: SampleOrderSeed[] = [
  {
    orderId: 'ord_sc_1004',
    orderNumber: 'SC-2026-1004',
    qrToken: 'SCQR-ALMADIES-1004',
    customerName: 'Fatou Kiné Ndiaye',
    customerPhone: '+221 77 542 18 90',
    customerAddress: 'Route des Almadies, Villa 42 face pharmacie',
    customerNeighborhood: 'Almadies',
    customerCity: 'Dakar',
    customerLat: 14.7458,
    customerLng: -17.5142,
    productName: 'Robe Wax Moderne Couture',
    productCategory: 'Mode',
    quantity: 2,
    totalPriceFcfa: 38000,
    merchantName: 'Atelier Teranga Mode',
    merchantPhone: '+221 78 210 44 12',
    paymentStatus: 'a_la_livraison',
    deliveryFeeFcfa: 2000,
    notes: 'Appeler 10 min avant arrivée au portail beige.',
  },
  {
    orderId: 'ord_sc_1002',
    orderNumber: 'SC-2026-1002',
    qrToken: 'SCQR-MERMOZ-1002',
    customerName: 'Mamadou Lamine Diallo',
    customerPhone: '+221 76 893 05 21',
    customerAddress: 'Mermoz Pyrotechnie, Immeuble Soleil 3e étage',
    customerNeighborhood: 'Mermoz',
    customerCity: 'Dakar',
    customerLat: 14.7069,
    customerLng: -17.4694,
    productName: 'Écouteurs Sans Fil Pro ANC',
    productCategory: 'Électronique',
    quantity: 1,
    totalPriceFcfa: 24500,
    merchantName: 'Dakar Tech Store',
    merchantPhone: '+221 77 332 90 15',
    paymentStatus: 'paye',
    deliveryFeeFcfa: 1500,
    notes: 'Déjà réglé via Wave. Remettre au gardien si occupé.',
  },
  {
    orderId: 'ord_sc_1005',
    orderNumber: 'SC-2026-1005',
    qrToken: 'SCQR-PARCELLES-1005',
    customerName: 'Aïssatou Mbaye',
    customerPhone: '+221 70 412 66 38',
    customerAddress: 'Parcelles Assainies Unité 17, près du marché',
    customerNeighborhood: 'Parcelles Assainies',
    customerCity: 'Dakar',
    customerLat: 14.7634,
    customerLng: -17.4417,
    productName: 'Coffret Beurre de Karité & Argan Bio',
    productCategory: 'Beauté',
    quantity: 3,
    totalPriceFcfa: 19500,
    merchantName: 'Nakar Cosmétiques',
    merchantPhone: '+221 77 605 71 22',
    paymentStatus: 'a_la_livraison',
    deliveryFeeFcfa: 1800,
    notes: 'Paiement Orange Money ou espèces.',
  },
  {
    orderId: 'ord_sc_1001',
    orderNumber: 'SC-2026-1001',
    qrToken: 'SCQR-MEDINA-1001',
    customerName: 'Cheikh Tidiane Sow',
    customerPhone: '+221 77 204 39 11',
    customerAddress: 'Rue 22 x 15 Médina, à côté boulangerie',
    customerNeighborhood: 'Médina',
    customerCity: 'Dakar',
    customerLat: 14.6821,
    customerLng: -17.4488,
    productName: 'Baskets Urbaines Runner 43',
    productCategory: 'Chaussures',
    quantity: 1,
    totalPriceFcfa: 29000,
    merchantName: 'Boutique Sandaga Plus',
    merchantPhone: '+221 76 118 45 60',
    paymentStatus: 'paye',
    deliveryFeeFcfa: 1200,
    notes: 'Client présent toute la matinée.',
  },
  {
    orderId: 'ord_sc_1003',
    orderNumber: 'SC-2026-1003',
    qrToken: 'SCQR-PLATEAU-1003',
    customerName: 'Ndèye Coumba Fall',
    customerPhone: '+221 78 441 27 04',
    customerAddress: 'Avenue Léopold Sédar Senghor, Imm. Fahd',
    customerNeighborhood: 'Plateau',
    customerCity: 'Dakar',
    customerLat: 14.6712,
    customerLng: -17.4375,
    productName: 'Panier Café Touba & Miel de Casamance',
    productCategory: 'Alimentation',
    quantity: 2,
    totalPriceFcfa: 14000,
    merchantName: 'Saveurs du Sénégal',
    merchantPhone: '+221 77 990 12 40',
    paymentStatus: 'a_la_livraison',
    deliveryFeeFcfa: 1000,
    notes: 'Déposer à l’accueil au rez-de-chaussée.',
  },
  {
    orderId: 'ord_sc_1006',
    orderNumber: 'SC-2026-1006',
    qrToken: 'SCQR-THIES-1006',
    customerName: 'Ibrahima Khalil Guèye',
    customerPhone: '+221 77 815 92 73',
    customerAddress: 'Quartier Randoulène, Avenue Caen, Thiès',
    customerNeighborhood: 'Randoulène',
    customerCity: 'Thiès',
    customerLat: 14.7916,
    customerLng: -16.9351,
    productName: 'Mixeur Inox Haute Puissance 1200W',
    productCategory: 'Maison',
    quantity: 1,
    totalPriceFcfa: 32500,
    merchantName: 'Maison Électro Dakar',
    merchantPhone: '+221 77 480 33 19',
    paymentStatus: 'paye',
    deliveryFeeFcfa: 3500,
    notes: 'Livraison inter-urbaine vers Thiès.',
  },
];
