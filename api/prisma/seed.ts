import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@printq.local').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin12345';

  const adminHash = await bcrypt.hash(adminPassword, 10);
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: { passwordHash: adminHash, role: 'admin', isVerified: true, isActive: true },
    create: {
      name: 'PrintQ Admin',
      email: adminEmail,
      passwordHash: adminHash,
      role: 'admin',
      isVerified: true,
      isActive: true,
    },
  });

  const staffHash = await bcrypt.hash('staff1234', 10);
  await prisma.user.upsert({
    where: { email: 'staff@sjec.ac.in' },
    update: {},
    create: {
      name: 'Print Shop Staff',
      email: 'staff@sjec.ac.in',
      passwordHash: staffHash,
      role: 'staff',
      isVerified: true,
      isActive: true,
    },
  });

  const studentHash = await bcrypt.hash('student1234', 10);
  await prisma.user.upsert({
    where: { email: 'student@sjec.ac.in' },
    update: {},
    create: {
      name: 'Demo Student',
      email: 'student@sjec.ac.in',
      passwordHash: studentHash,
      role: 'student',
      isVerified: true,
      isActive: true,
    },
  });

  const rules: Array<{
    paperSize: string;
    colorMode: 'bw' | 'color';
    sides: 'single' | 'double';
    pricePerPagePaise: number;
  }> = [
    { paperSize: 'A4', colorMode: 'bw', sides: 'single', pricePerPagePaise: 200 },
    { paperSize: 'A4', colorMode: 'bw', sides: 'double', pricePerPagePaise: 150 },
    { paperSize: 'A4', colorMode: 'color', sides: 'single', pricePerPagePaise: 1000 },
    { paperSize: 'A4', colorMode: 'color', sides: 'double', pricePerPagePaise: 800 },
    { paperSize: 'A3', colorMode: 'bw', sides: 'single', pricePerPagePaise: 400 },
    { paperSize: 'A3', colorMode: 'color', sides: 'single', pricePerPagePaise: 2000 },
  ];

  for (const rule of rules) {
    await prisma.pricingRule.upsert({
      where: {
        paperSize_colorMode_sides: {
          paperSize: rule.paperSize,
          colorMode: rule.colorMode,
          sides: rule.sides,
        },
      },
      update: { pricePerPagePaise: rule.pricePerPagePaise, active: true },
      create: rule,
    });
  }

  const bindings = [
    { name: 'Stapled', feePaise: 500, extraMinutes: 1 },
    { name: 'Spiral Binding', feePaise: 2500, extraMinutes: 5 },
    { name: 'Soft Cover Binding', feePaise: 4000, extraMinutes: 8 },
  ];

  for (const binding of bindings) {
    await prisma.bindingOption.upsert({
      where: { name: binding.name },
      update: { feePaise: binding.feePaise, extraMinutes: binding.extraMinutes, active: true },
      create: binding,
    });
  }

  const settings: Array<{ key: string; value: string | number | boolean }> = [
    { key: 'shop_name', value: 'SJEC PrintQ Center' },
    { key: 'upi_id', value: 'sinchanakadri@oksbi' },
    { key: 'upi_qr_image', value: '' },
    { key: 'shop_open', value: true },
    { key: 'payment_window_minutes', value: 15 },
  ];

  for (const setting of settings) {
    if (setting.key === 'upi_qr_image') {
      await prisma.setting.upsert({
        where: { key: setting.key },
        update: {},
        create: setting,
      });
      continue;
    }
    await prisma.setting.upsert({
      where: { key: setting.key },
      update: { value: setting.value },
      create: setting,
    });
  }

  console.log('Seeded PrintQ database successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
