from django.urls import re_path

from .consumers import DraftConsumer

websocket_urlpatterns = [
    re_path(r"^ws/drafts/(?P<code>[A-Za-z0-9]{1,16})/$", DraftConsumer.as_asgi()),
]
