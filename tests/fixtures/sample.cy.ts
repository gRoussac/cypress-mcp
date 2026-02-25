describe("Sample Login Suite", () => {
  it("shows login form", () => {
    cy.visit("/login");
    cy.get("input[name=email]").should("be.visible");
    cy.get("input[name=password]").should("be.visible");
    cy.get("button[type=submit]").should("contain", "Login");
  });

  it("shows error on invalid credentials", () => {
    cy.visit("/login");
    cy.get("input[name=email]").type("bad@example.com");
    cy.get("input[name=password]").type("wrongpassword");
    cy.get("button[type=submit]").click();
    cy.get(".error-message").should("be.visible");
  });
});
