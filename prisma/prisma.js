// global prisma initialization

const { PrismaClient, Prisma } = require('@prisma/client');

if (!global.prisma) {
  global.prisma = new PrismaClient();
}

module.exports = { prisma: global.prisma,
    PrismaClient};
