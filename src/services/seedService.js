import { doc, getDoc, setDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import { ref as dbRef, get as rtdbGet, set as rtdbSet } from 'firebase/database';
import { db, rtdb } from './firebase';

/**
 * Seeder inicial para garantir que o Realtime Database e Firestore possuam as configurações:
 * - Realtime Database: settings/platform (toggles e company)
 * - Firestore: invitations e products
 */
export async function seedInitialDataIfEmpty() {
  try {
    // 1. Verificar e criar settings/platform no Realtime Database
    try {
      const rtdbPlatformRef = dbRef(rtdb, 'settings/platform');
      const rtdbSnap = await rtdbGet(rtdbPlatformRef);
      if (!rtdbSnap.exists()) {
        await rtdbSet(rtdbPlatformRef, {
          toggles: {
            platform: true,
            maintenance: false,
            email: true,
            newClients: true,
            receipt: true,
            transfer: true,
            warning: false,
            paymentDelayAlert: false
          },
          company: {
            platformName: "Vendário",
            email: "suporte@vendario.com.br",
            phone: "+55 (11) 99999-8888",
            address: "Av. Paulista, 1000 - São Paulo, SP"
          },
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
        console.log('Seed: Realtime Database settings/platform inicializado.');
      }
    } catch (rtdbErr) {
      console.warn('Aviso ao seedar Realtime Database:', rtdbErr);
    }

    // 2. Verificar e criar convites padrão na coleção invitations
    const vipInviteRef = doc(db, 'invitations', 'VIP2026');
    const vipSnap = await getDoc(vipInviteRef);

    if (!vipSnap.exists()) {
      await setDoc(vipInviteRef, {
        id: "VIP2026",
        code: "VIP2026",
        status: "active",
        createdBy: "system",
        creatorName: "Administrador Vendário",
        usedCount: 0,
        maxUses: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, 'invitations', 'VENDARIO'), {
        id: "VENDARIO",
        code: "VENDARIO",
        status: "active",
        createdBy: "system",
        creatorName: "Administrador Vendário",
        usedCount: 0,
        maxUses: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, 'invitations', 'AMIGO2'), {
        id: "AMIGO2",
        code: "AMIGO2",
        status: "active",
        createdBy: "system",
        creatorName: "Administrador Vendário",
        usedCount: 0,
        maxUses: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      console.log('Seed: Convites iniciais (VIP2026, VENDARIO, AMIGO2) criados.');
    }

    // 3. Catálogo de produtos é gerenciado via Painel Administrativo.
  } catch (err) {
    console.warn('Seed ignorado ou sem permissão direta:', err);
  }
}
