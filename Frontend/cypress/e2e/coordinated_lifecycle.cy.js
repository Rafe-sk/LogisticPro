const button = (text) => cy.contains('button', new RegExp('^' + text + '$')).should('be.enabled')
const act = (text) => button(text).click()
const phone = '9000000000'
const signIn = ({ email, password }, path) => {
  cy.clearCookies()
  cy.request({ url: '/api/user/login', method: 'POST', body: { email, password }, log: false })
  cy.visit(path)
}

function address(step, city, pin) {
  cy.get('#' + step + '-contact').type(phone)
  cy.get('#' + step + '-address').type('Coordination Fixture Road')
  cy.get('#' + step + '-city').type(city)
  cy.get('#' + step + '-pincode').type(pin)
  cy.get('#' + step + '-state').type('Maharashtra')
  cy.get('#' + step + '-next-btn').click()
}

function noOverflow() {
  cy.document().should((doc) => {
    expect(doc.documentElement.scrollWidth).to.be.at.most(doc.documentElement.clientWidth + 1)
  })
}

function assign(name) {
  act(name)
  cy.get('form[aria-label="Assign transport"] select option').contains('rider').should('exist')
  cy.get('select[name=agentId]').select(1)
  act('Save assignment')
  cy.contains('Assigned to rider').should('be.visible')
}

function hand(action, submit) {
  act(action)
  cy.get('form[aria-label="Verify shipment handover"]').within(() => {
    cy.contains('Document · 1 kg').should('be.visible')
    cy.get('input[type=checkbox]').check()
    act(submit)
  })
  cy.contains(submit === 'Accept parcel' ? 'Parcel receipt recorded.' : 'Parcel dispatch recorded.').should('be.visible')
}

function takePickup() {
  act('Start pickup')
  cy.contains('button', 'Mark parcel collected').should('not.exist')
  act('Arrived at pickup')
  act('Mark parcel collected')
}

describe('Coordinated operations on the synthetic network', () => {
  let roles

  before(() => cy.task('lifecycleFixture', null, { log: false }).then((fixture) => { roles = fixture }))

  it('books on mobile and completes a hub delivery through coordinated handovers', () => {
    cy.viewport(320, 780)
    signIn(roles.customer, '/dashboard')
    cy.get('button[aria-label="Open workspace navigation"]').click()
    cy.get('dialog[open]').should('be.visible')
    cy.get('body').should('have.css', 'overflow', 'hidden')
    cy.focused().should('have.attr', 'aria-label', 'Close workspace navigation')
    cy.press(Cypress.Keyboard.Keys.ESC)
    cy.get('dialog[open]').should('not.exist')
    cy.focused().should('have.attr', 'aria-label', 'Open workspace navigation')
    cy.get('button[aria-label="Open workspace navigation"]').click()
    cy.screenshot('mobile-workspace-drawer', { capture: 'viewport' })
    cy.get('dialog[open]').contains('a', 'Overview').click()
    cy.get('dialog[open]').should('not.exist')
    noOverflow()

    cy.get('#dashboard-create-order').click()
    cy.location('pathname').should('eq', '/pickup')
    cy.contains('h2', 'Shipment summary').should('not.be.visible')
    address('pickup', 'Pune', '411001')
    cy.location('pathname').should('eq', '/delivery')
    cy.contains('h2', 'Shipment summary').should('not.be.visible')
    address('delivery', 'Mumbai', '400001')
    cy.location('pathname').should('eq', '/parcel')
    cy.contains('h2', 'Shipment summary').should('not.be.visible')
    for (const [field, value] of [['weight', '1'], ['length', '20'], ['breadth', '12'], ['height', '2']]) cy.get('#parcel-' + field).type(value)
    cy.get('#parcel-next-btn').click()
    cy.location('pathname').should('eq', '/payment')
    cy.contains('h2', 'Shipment summary').should('not.be.visible')
    cy.contains('h2', 'Booking details').should('be.visible')
    noOverflow()
    cy.viewport(1280, 850)
    cy.contains('h2', 'Shipment summary').should('be.visible')
    cy.intercept('POST', '**/api/payment/createPayment').as('booking')
    cy.get('#submit-payment-btn').should('be.enabled').click()
    cy.wait('@booking').then(({ response }) => {
      const id = response.body.order.orderID
      const assignmentPage = '/agent?shipment=' + id
      signIn(roles.originManager, '/hub')
      assign('Assign rider')
      signIn(roles.rider, assignmentPage)
      takePickup()
      act('Start trip to origin hub')
      act('Arrived at hub')
      act('Request hub handover')
      cy.contains('Waiting for the hub to confirm').should('be.visible')

      signIn(roles.originManager, '/hub')
      cy.get('button[aria-label^=Notifications]').should('have.attr', 'aria-label', 'Notifications (1 unread)').click()
      cy.contains('strong', 'Parcel awaiting receipt').should('be.visible')
      cy.contains('a', 'View shipment').click()
      cy.location('search').should('include', 'tab=receive')
      hand('Verify receipt', 'Accept parcel')
      cy.contains('button', /^Inventory/).click()
      assign('Assign transport')
      cy.contains('button', 'Verify dispatch').should('not.exist')

      signIn(roles.rider, assignmentPage)
      act('Ready to collect at hub')
      cy.contains('button', 'Begin intercity transit').should('not.exist')
      signIn(roles.originManager, '/hub?tab=dispatch')
      hand('Verify dispatch', 'Release parcel to rider')
      signIn(roles.rider, assignmentPage)
      act('Begin intercity transit')
      act('Arrived at hub')
      act('Request hub handover')

      signIn(roles.destinationManager, '/hub?tab=receive')
      hand('Verify receipt', 'Accept parcel')
      cy.contains('button', /^Inventory/).click()
      assign('Assign rider')
      signIn(roles.rider, assignmentPage)
      act('Ready to collect at hub')
      signIn(roles.destinationManager, '/hub?tab=dispatch')
      hand('Verify dispatch', 'Release parcel to rider')
      signIn(roles.rider, assignmentPage)
      act('Start delivery')
      cy.contains('button', 'Mark delivered').should('not.exist')
      act('Arrived at delivery location')

      signIn(roles.customer, '/orders/' + id)
      cy.request({ url: '/api/order/handover-code', method: 'POST', body: { orderID: id }, log: false }).its('body.code').then((code) => {
        signIn(roles.rider, assignmentPage)
        cy.contains('label', 'Six-digit handover code').invoke('attr', 'for').then((field) =>
          cy.get('[id="' + field + '"]').type(code, { log: false }))
        cy.contains('label', 'I collected').find('input').check()
        act('Mark delivered')
      })
      signIn(roles.customer, '/orders/' + id)
      cy.get('ol[aria-label="Shipment timeline"]').contains('Delivered').should('be.visible')
      for (const width of [320, 360, 390, 768, 1280]) { cy.viewport(width, 850); noOverflow() }
      cy.viewport(390, 850)
      cy.get('button[aria-label="Switch to dark mode"]').click()
      cy.get('button[aria-label^=Notifications]').click()
      cy.contains('strong', 'Delivered').should('be.visible')
      noOverflow()
      cy.screenshot('customer-notifications-dark', { capture: 'viewport' })
      button('Mark all as read').click()
      cy.get('button[aria-label="Notifications (0 unread)"]').should('exist')
      cy.reload()
      cy.get('button[aria-label="Notifications (0 unread)"]').should('exist')
    })
  })

  it('records a failed direct delivery and verifies the return without receiver cash', () => {
    signIn(roles.customer, '/dashboard')
    cy.request('POST', '/api/order/createOrder', {}).then(({ body: { orderID } }) => {
      const pickup = { orderID, address: 'Fixture lane', contact: phone, city: 'Pune', state: 'Maharashtra' }
      cy.request('POST', '/api/address/createPickupAddress', { ...pickup, pincode: '411001' })
      cy.request('POST', '/api/address/createDeliveryAddress', { ...pickup, pincode: '411002' })
      cy.request('POST', '/api/parcel/createParcel', { orderID, parcelType: 'document', weight: 1, length: 20, breadth: 12, height: 2 })
      cy.request('POST', '/api/order/quote', { orderID, payer: 'receiver' }).its('body').then(({ revision, planReference }) => {
        cy.request('POST', '/api/payment/createPayment', { orderID, revision, planReference, paymentMethod: 'COD', payer: 'receiver' })
      })
      const path = '/agent?shipment=' + orderID
      signIn(roles.rider, path)
      takePickup()
      act('Start delivery')
      act('Arrived at delivery location')
      act('Record failed delivery')
      cy.get('form[aria-label="Record failed delivery"]').within(() => {
        cy.get('input[type=checkbox]').check()
        act('Record failure')
      })
      cy.contains('Delivery attempt failed').should('be.visible')
      signIn(roles.admin, '/admin/failed')
      cy.request('POST', '/api/ops/admin/review-delivery', { orderID, action: 'return' })
      signIn(roles.rider, path)
      act('Start return to sender')
      act('Arrived at sender')
      signIn(roles.customer, '/orders/' + orderID)
      cy.request({ url: '/api/order/handover-code', method: 'POST', body: { orderID }, log: false }).its('body.code').then((code) => {
        signIn(roles.rider, path)
        cy.contains('label', 'Six-digit handover code').invoke('attr', 'for').then((field) =>
          cy.get('[id="' + field + '"]').type(code, { log: false }))
        cy.contains('label', 'I collected').should('not.exist')
        act('Confirm return to sender')
      })
      signIn(roles.customer, '/orders/' + orderID)
      cy.contains('Not collected — Returned to sender').should('be.visible')
    })
  })
})
