const typeDefs = `
    type User {
        name: String
        email: String!
        phone: String
        address: String
        city: String
        pincode: String
        state: String
    }

    type Order {
        userid: String!
        orderID: String!
        status: String!
        trackingReference: String
    }

    type OrderDetail {
        orderId: String!
        date: String!
        status: String!
        totalAmount: Float!
        amountMinor: Int
        paymentStatus: String
        trackingReference: String
        canCancel: Boolean!
        nextStep: String
    }

    enum ParcelType {
        document
        Box
        Suitcase
        Backpack
        Other
    }

    type Parcel {
        id: ID!
        orderID: String!
        parcelType: ParcelType!
        weight: Float!
        length: Float
        breadth: Float
        height: Float
        fragile: Boolean
        description: String
    }

    type Payment {
        orderID: String!
        price: Float!
        amountMinor: Int
        currency: String
        paymentMethod: String!
        paymentStatus: String!
        date: String!
    }

    type Query {
        getUserByEmail(email: String!): User
        getOrder(userid: String!, orderID: String!): Order
        getOrdersByUser(userid: String!, limit: Int! = 100, offset: Int! = 0): [OrderDetail]
        getParcel(orderID: String!): Parcel
        getPayment(orderID: String!): Payment
    }
`;

export default typeDefs;
