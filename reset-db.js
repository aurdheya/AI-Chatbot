let prisma;

async function main() {
  const { PrismaClient } = await import('@prisma/client');
  prisma = new PrismaClient();

  await prisma.user.deleteMany({});
  console.log('Successfully cleared all local users. You can now log in cleanly.');
}

main()
  .catch(e => {
    console.error('Error clearing database:', e);
    process.exit(1);
  })
  .finally(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
  });
