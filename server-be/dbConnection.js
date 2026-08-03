const mongoose = require('mongoose')
const dotenv=require('dotenv').config()
function connectDatabase() {
    // uriskeletton: `mongodb+srv://${username}:${password}@${clustername}.l3ob6ss.mongodb.net/${databasename}?retryWrites=true&w=majority&appName=farzi-cluster`
   const mongoUri = process.env.MONGODB_URI

   if (!mongoUri) {
     console.error('MONGODB_URI is not set in environment variables. Server cannot connect to the database.')
     return
   }

   mongoose.connect(mongoUri)
    .then(() => { console.log('Database is connected') })
    .catch((error) => {
      console.error('Database connection failed:', error.message)
    })
}

module.exports = {
    connectDatabase
}
