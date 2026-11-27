from django.urls import path
from . import views

urlpatterns = [
    path("sales/", views.sales_list, name="sales_list"),
    path("sales/<str:sale_id>/", views.sales_detail, name="sales_detail"),
    path("expenses/", views.expenses_list, name="expenses_list"),
    path("expenses/<str:expense_id>/", views.expenses_detail, name="expenses_detail"),
    path("summary/", views.profit_summary, name="profit_summary"),
    path("analytics/weekly-profit/", views.weekly_profit, name="weekly_profit"),
]