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
        stage: String
        shipmentType: String
        assignmentState: String
        trackingReference: String
    }

    type OrderDetail {
        orderId: String!
        date: String!
        status: String!
        stage: String
        totalAmount: Float!
        amountMinor: Int
        paymentStatus: String
        shipmentType: String
        assignmentState: String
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

    type AssignedShipment {
        orderID: String!
        status: String!
        stage: String
        shipmentType: String
        assignmentMode: String
        active: Boolean
    }

    type ManagedHub {
        id: ID!
        name: String!
        city: String!
        active: Boolean!
    }

    type OperationsSummary {
        submitted: Int!
        direct: Int!
        hub: Int!
        pending: Int!
        active: Int!
        delivered: Int!
        cancelled: Int!
        automatic: Int!
        manual: Int!
        available: Int!
        busy: Int!
        hubs: Int!
        customers: Int!
        cashMinor: Float!
        cashCount: Int!
    }

    type Query {
        assignedShipments(limit: Int! = 50, offset: Int! = 0): [AssignedShipment!]!
        managedHubs: [ManagedHub!]!
        operationsSummary: OperationsSummary!

        getUserByEmail(email: String!): User
        getOrder(userid: String!, orderID: String!): Order
        getOrdersByUser(userid: String!, limit: Int! = 100, offset: Int! = 0): [OrderDetail]
        getParcel(orderID: String!): Parcel
        getPayment(orderID: String!): Payment
    }
`;

export default typeDefs;
