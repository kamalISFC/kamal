const express = require('express')
const router = express.Router()
 
const CRUDRouter = require('./CRUDRouter')
 
 
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

 
 
const model = prisma.Maintenanceconfiguration;
 
class MaintenanceRouter extends CRUDRouter {
  constructor(model) {
    super(model);
  }
 
  setupRoutes() {
    //super.setupRoutes();
 
    this.router.get('/active', this.getActiveConfiguration.bind(this));
  }
 
  async getActiveConfiguration(req, res) {
    try {
      const currentDate = new Date();
      const currentTime = new Date();
     
      currentDate.setHours(0, 0, 0, 0);
     
      const activeConfig = await prisma.Maintenanceconfiguration.findFirst({
        where: {
          AND: [
            { is_active: true },
            { date: { gte: currentDate } },
            { end_time: { gte: currentTime } },
          ],
        },
        orderBy: {
          date: 'desc',
        },
      });

      console.log("active",activeConfig)
      
      return res.status(200).json(activeConfig)
 
    } catch (error) {
      console.error('Error fetching active maintenance configuration:', error);
      res.status(500).json({ error: 'Error fetching active maintenance configuration' });
    }
  }
}
 
const RouterInstance = new MaintenanceRouter(model);
const Router = RouterInstance.getRouter();
 
module.exports = Router;